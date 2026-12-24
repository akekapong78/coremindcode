import { Effect } from "effect"
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import fsSync from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  downloadTelegramFile,
  ensureAutoStart,
  getCliCommandArgs,
  isPidAlive,
  readRunningTelegramPid,
  readTelegramConfig,
  sendLongMessage,
  startWindowsScheduledTask,
  telegramDir,
  telegramLogPath,
  telegramPidPath,
  tgApi,
  writeTelegramConfig,
} from "./shared"

interface TgMessage {
  message_id: number
  chat: { id: number }
  from?: { first_name?: string }
  text?: string
  caption?: string
  reply_to_message?: {
    text?: string
    caption?: string
    from?: { first_name?: string }
  }
  photo?: Array<{ file_id: string }>
  document?: { file_id: string; file_name?: string }
}

interface TgUpdate {
  update_id: number
  message?: TgMessage
}

const BOT_COMMANDS = [
  { command: "help", description: "Show command list & help" },
  { command: "status", description: "Check bot status, uptime & session" },
  { command: "cmd", description: "Run shell/PowerShell command on host" },
  { command: "cwd", description: "Get or set working directory" },
  { command: "model", description: "View or switch AI model" },
  { command: "new", description: "Reset active conversation session" },
  { command: "session", description: "Check session continuity status" },
  { command: "cancel", description: "Cancel currently running task" },
]

function formatUptime(startedAt: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

function killProcessTree(child: ChildProcess) {
  if (process.platform === "win32" && child.pid) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true })
    return
  }
  child.kill("SIGTERM")
}

async function registerBotCommands(botToken: string, allowedChatIds: number[]) {
  await tgApi(botToken, "setMyCommands", { commands: BOT_COMMANDS }).catch(() => {})
  await tgApi(botToken, "setMyCommands", {
    commands: BOT_COMMANDS,
    scope: { type: "all_private_chats" },
  }).catch(() => {})
  for (const chatId of allowedChatIds) {
    await tgApi(botToken, "setMyCommands", {
      commands: BOT_COMMANDS,
      scope: { type: "chat", chat_id: chatId },
    }).catch(() => {})
  }
}

export default Runtime.handler(Commands.commands.telegram.commands.start, ({ foreground }) =>
  Effect.promise(async () => {
    const config = await readTelegramConfig()
    if (!config) {
      process.stderr.write('Telegram is not configured yet. Run "coremindcode telegram setup" first.\n')
      process.exitCode = 1
      return
    }

    if (!foreground) {
      const autoStart = await ensureAutoStart()
      const existingPid = await readRunningTelegramPid()
      if (existingPid) {
        process.stdout.write(`Telegram bot is already running in background (PID ${existingPid})\n`)
        process.stdout.write(
          `Auto-start on login: ${autoStart.ok ? `enabled (${autoStart.detail})` : `failed (${autoStart.detail})`}\n`,
        )
        return
      }

      await fs.mkdir(telegramDir(), { recursive: true })

      const waitForPid = async (timeoutMs: number) => {
        const deadline = Date.now() + timeoutMs
        while (Date.now() < deadline) {
          const pid = await readRunningTelegramPid()
          if (pid) return pid
          await new Promise((r) => setTimeout(r, 250))
        }
        return undefined
      }

      if (process.platform === "win32" && autoStart.ok && startWindowsScheduledTask()) {
        const taskPid = await waitForPid(5000)
        if (taskPid) {
          process.stdout.write(`Telegram bot started in background (PID ${taskPid})\n`)
          process.stdout.write(`Workdir: ${config.workdir}\n`)
          process.stdout.write(`Log: ${telegramLogPath()}\n`)
          process.stdout.write(`Auto-start on login: enabled (${autoStart.detail})\n`)
          return
        }
      }

      const args = getCliCommandArgs(["telegram", "start", "--foreground"])
      const logFd = fsSync.openSync(telegramLogPath(), "a")
      try {
        const child = spawn(process.execPath, args, {
          cwd: config.workdir,
          detached: true,
          windowsHide: true,
          stdio: ["ignore", logFd, logFd],
          env: process.env,
        })
        child.unref()

        const pid = (await waitForPid(3000)) ?? child.pid
        if (!pid || !isPidAlive(pid)) {
          process.stderr.write(`Failed to start Telegram bot in background. Check log: ${telegramLogPath()}\n`)
          process.exitCode = 1
          return
        }

        process.stdout.write(`Telegram bot started in background (PID ${pid})\n`)
        process.stdout.write(`Workdir: ${config.workdir}\n`)
        process.stdout.write(`Log: ${telegramLogPath()}\n`)
        process.stdout.write(
          `Auto-start on login: ${autoStart.ok ? `enabled (${autoStart.detail})` : `failed (${autoStart.detail})`}\n`,
        )
      } finally {
        fsSync.closeSync(logFd)
      }
      return
    }

    const existingPid = await readRunningTelegramPid()
    if (existingPid && existingPid !== process.pid) {
      process.stdout.write(`Telegram bot is already running (PID ${existingPid}). Exiting duplicate.\n`)
      return
    }

    await fs.mkdir(telegramDir(), { recursive: true })
    await fs.writeFile(telegramPidPath(), String(process.pid), "utf8")

    const cleanup = async () => {
      try {
        const raw = await fs.readFile(telegramPidPath(), "utf8")
        if (Number(raw.trim()) === process.pid) {
          await fs.rm(telegramPidPath(), { force: true })
        }
      } catch {}
    }
    process.on("SIGINT", () => {
      void cleanup().finally(() => process.exit(0))
    })
    process.on("SIGTERM", () => {
      void cleanup().finally(() => process.exit(0))
    })

    const startedAt = Date.now()
    let workdir = config.workdir
    let currentModel = config.model
    let hasActiveSession = false
    let currentChild: ChildProcess | undefined
    let wasCancelled = false

    await registerBotCommands(config.botToken, config.allowedChatIds)
    for (const chatId of config.allowedChatIds) {
      await tgApi(config.botToken, "sendMessage", {
        chat_id: chatId,
        text: "🟢 CoreMindCode Telegram Bot พร้อมใช้งานแล้ว\nพิมพ์ /help เพื่อดูคำสั่งทั้งหมด",
      }).catch(() => {})
    }

    const runShellCommand = async (chatId: number, command: string) => {
      if (currentChild) {
        await sendLongMessage(config.botToken, chatId, "⚠️ มีงานค้างอยู่ ใช้ /cancel ก่อนครับ")
        return
      }
      const placeholder = await tgApi<{ message_id: number }>(config.botToken, "sendMessage", {
        chat_id: chatId,
        text: "⏳ Running...",
      }).catch(() => ({ ok: false, result: undefined }))
      const msgId = placeholder.result?.message_id

      wasCancelled = false
      const shell = process.platform === "win32" ? "powershell" : "sh"
      const shellArgs =
        process.platform === "win32" ? ["-NoProfile", "-Command", command] : ["-c", command]

      const output = await new Promise<string>((resolve) => {
        let settled = false
        const child = spawn(shell, shellArgs, {
          cwd: workdir,
          stdio: ["ignore", "pipe", "pipe"],
          env: process.env,
          windowsHide: true,
        })
        currentChild = child

        let out = ""
        child.stdout.on("data", (chunk) => {
          out += String(chunk)
        })
        child.stderr.on("data", (chunk) => {
          out += String(chunk)
        })

        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          killProcessTree(child)
          resolve("⏱️ Timeout (60s)")
        }, 60_000)

        child.on("close", (code) => {
          clearTimeout(timer)
          if (settled) return
          settled = true
          if (wasCancelled) return resolve("🛑 Cancelled")
          const clean = out.trim()
          resolve(clean ? clean : `(completed with exit code ${code ?? 0})`)
        })
        child.on("error", (err) => {
          clearTimeout(timer)
          if (settled) return
          settled = true
          resolve(`🚨 Error: ${err.message}`)
        })
      })

      currentChild = undefined
      if (msgId) {
        await tgApi(config.botToken, "deleteMessage", { chat_id: chatId, message_id: msgId }).catch(() => {})
      }
      await sendLongMessage(config.botToken, chatId, output)
    }

    const runAgentPrompt = async (chatId: number, prompt: string, attachedFile?: string) => {
      if (currentChild) {
        await sendLongMessage(config.botToken, chatId, "⚠️ มีงานค้างอยู่ ใช้ /cancel ก่อนครับ")
        return
      }

      const placeholder = await tgApi<{ message_id: number }>(config.botToken, "sendMessage", {
        chat_id: chatId,
        text: "⏳ กำลังทำ...",
      }).catch(() => ({ ok: false, result: undefined }))
      const msgId = placeholder.result?.message_id

      wasCancelled = false
      const runArgs = ["run", "--auto"]
      if (hasActiveSession) runArgs.push("--continue")
      if (currentModel) runArgs.push("--model", currentModel)
      if (attachedFile) runArgs.push("--file", attachedFile)
      runArgs.push(`[Telegram Remote Client | Chat ID: ${chatId}]\n${prompt}`)

      const fullArgs = getCliCommandArgs(runArgs)
      const output = await new Promise<string>((resolve) => {
        let settled = false
        const child = spawn(process.execPath, fullArgs, {
          cwd: workdir,
          stdio: ["ignore", "pipe", "pipe"],
          env: process.env,
          windowsHide: true,
        })
        currentChild = child

        let stdout = ""
        let stderr = ""
        let lastPreviewAt = Date.now()

        const maybeUpdatePreview = () => {
          if (!msgId) return
          if (Date.now() - lastPreviewAt < 15_000) return
          lastPreviewAt = Date.now()
          const tail = (stdout || stderr).trim().slice(-800)
          if (!tail) return
          void tgApi(config.botToken, "editMessageText", {
            chat_id: chatId,
            message_id: msgId,
            text: `⏳ กำลังทำ...\n\`\`\`\n${tail}\n\`\`\``,
          }).catch(() => {})
        }

        child.stdout.on("data", (chunk) => {
          stdout += String(chunk)
          maybeUpdatePreview()
        })
        child.stderr.on("data", (chunk) => {
          stderr += String(chunk)
          maybeUpdatePreview()
        })

        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          killProcessTree(child)
          resolve("⏱️ Timeout (600s)")
        }, 600_000)

        child.on("close", (code) => {
          clearTimeout(timer)
          if (settled) return
          settled = true
          if (wasCancelled) return resolve("🛑 Cancelled")
          hasActiveSession = true
          if (stdout.trim()) return resolve(stdout.trim())
          if (stderr.trim()) return resolve(`[exit ${code ?? 1}]\n${stderr.trim()}`)
          resolve(`(completed with exit code ${code ?? 0})`)
        })
        child.on("error", (err) => {
          clearTimeout(timer)
          if (settled) return
          settled = true
          resolve(`🚨 Failed to run coremindcode: ${err.message}`)
        })
      })

      currentChild = undefined
      if (msgId) {
        await tgApi(config.botToken, "deleteMessage", { chat_id: chatId, message_id: msgId }).catch(() => {})
      }
      if (wasCancelled) {
        await sendLongMessage(config.botToken, chatId, "🛑 Cancelled")
        return
      }
      await sendLongMessage(config.botToken, chatId, `✅ Done\n\n${output}`)
    }

    const handleMessage = async (msg: TgMessage) => {
      const chatId = msg.chat.id
      if (!config.allowedChatIds.includes(chatId)) {
        await sendLongMessage(config.botToken, chatId, `Unauthorized Chat ID: ${chatId}`)
        return
      }

      let rawText = (msg.text ?? msg.caption ?? "").trim()
      let attachedFile: string | undefined

      const fileId = msg.photo?.[msg.photo.length - 1]?.file_id ?? msg.document?.file_id
      if (fileId) {
        attachedFile = await downloadTelegramFile(
          config.botToken,
          fileId,
          path.join(os.homedir(), "Downloads"),
          msg.document?.file_name,
        )
        if (!rawText) {
          rawText = attachedFile
            ? `ช่วยดูไฟล์นี้ให้หน่อย: ${attachedFile}`
            : "ช่วยดูไฟล์ที่แนบมาให้หน่อย"
        }
      }

      if (!rawText) return

      if (msg.reply_to_message) {
        const origText = (msg.reply_to_message.text ?? msg.reply_to_message.caption ?? "").trim()
        if (origText) {
          const fromName = msg.reply_to_message.from?.first_name ?? "ข้อความก่อนหน้า"
          const trimmed = origText.length > 500 ? `${origText.slice(0, 500)}...` : origText
          rawText = `[อ้างถึงข้อความของ ${fromName}]:\n"""\n${trimmed}\n"""\n\n${rawText}`
        }
      }

      const firstToken = rawText.split(/\s+/)[0] ?? ""
      const cmdToken = firstToken.toLowerCase().split("@")[0] ?? ""
      const cmdArg = rawText.slice(firstToken.length).trim()

      if (cmdToken === "/start" || cmdToken === "/help") {
        await sendLongMessage(
          config.botToken,
          chatId,
          [
            "🤖 CoreMindCode Telegram Bot Commands",
            "",
            "• (ข้อความใดๆ) → สั่ง CoreMindCode ทำงาน (ต่อ session เดิมต่อเนื่อง)",
            "• /new (หรือ /reset-ss) → เริ่มต้น session ใหม่",
            "• /session → ตรวจสถานะ session continuity",
            "• /status → ตรวจสถานะบอท, uptime และ workdir",
            "• /model [name] → ดูหรือเปลี่ยนโมเดล",
            "• /cwd [path] (หรือ /cd, /pwd) → ดูหรือเปลี่ยนโฟลเดอร์ทำงาน",
            "• /cmd <คำสั่ง> → รันคำสั่ง Shell/PowerShell บนเครื่อง",
            "• /cancel → ยกเลิกคำสั่งที่กำลังรันอยู่",
            "• /help → แสดงวิธีใช้งานนี้",
          ].join("\n"),
        )
        return
      }

      if (cmdToken === "/cancel") {
        if (currentChild) {
          wasCancelled = true
          killProcessTree(currentChild)
          await sendLongMessage(config.botToken, chatId, "🛑 Cancelling...")
        } else {
          await sendLongMessage(config.botToken, chatId, "ℹ️ ไม่มีงานค้างอยู่")
        }
        return
      }

      if (cmdToken === "/status" || cmdToken === "/staus") {
        await sendLongMessage(
          config.botToken,
          chatId,
          [
            "🤖 CoreMindCode Bot Status",
            `• PID: ${process.pid}`,
            `• Uptime: ${formatUptime(startedAt)}`,
            `• Running job: ${currentChild ? "✅ Yes" : "❌ No"}`,
            `• Session: ${hasActiveSession ? "continuing (--continue)" : "new on next prompt"}`,
            `• Model: ${currentModel ?? "default"}`,
            `• CWD: ${workdir}`,
          ].join("\n"),
        )
        return
      }

      if (cmdToken === "/new" || cmdToken === "/reset-ss") {
        hasActiveSession = false
        await sendLongMessage(
          config.botToken,
          chatId,
          "🔄 รีเซ็ต Session เรียบร้อยแล้วครับ\nข้อความถัดไปจะเริ่ม Session ใหม่ทันที",
        )
        return
      }

      if (cmdToken === "/session") {
        await sendLongMessage(
          config.botToken,
          chatId,
          hasActiveSession
            ? "🆔 Session continuity: active (กำลังต่อ session ล่าสุด)"
            : "ℹ️ ยังไม่มี active session (ข้อความถัดไปจะเริ่ม session ใหม่)",
        )
        return
      }

      if (cmdToken === "/pwd") {
        await sendLongMessage(config.botToken, chatId, `📂 CWD ปัจจุบัน: ${workdir}`)
        return
      }

      if (cmdToken === "/cwd" || cmdToken === "/cd") {
        if (!cmdArg) {
          await sendLongMessage(
            config.botToken,
            chatId,
            `📂 CWD ปัจจุบัน: ${workdir}\n\n💡 วิธีเปลี่ยน: /cwd <path>`,
          )
          return
        }
        const unquoted =
          (cmdArg.startsWith('"') && cmdArg.endsWith('"')) ||
          (cmdArg.startsWith("'") && cmdArg.endsWith("'"))
            ? cmdArg.slice(1, -1).trim()
            : cmdArg
        const target = path.resolve(workdir, unquoted)
        try {
          const stat = await fs.stat(target)
          if (stat.isDirectory()) {
            workdir = target
            await writeTelegramConfig({ ...config, workdir, model: currentModel }).catch(() => {})
            await sendLongMessage(config.botToken, chatId, `📂 CWD → ${workdir}`)
          } else {
            await sendLongMessage(config.botToken, chatId, `❌ Not a directory: ${target}`)
          }
        } catch {
          await sendLongMessage(config.botToken, chatId, `❌ Directory not found: ${target}`)
        }
        return
      }

      if (cmdToken === "/model") {
        if (!cmdArg) {
          await sendLongMessage(
            config.botToken,
            chatId,
            `🧠 Model ปัจจุบัน: ${currentModel ?? "default"}\n\n💡 วิธีเปลี่ยน: /model <provider/model> หรือ /model default`,
          )
          return
        }
        currentModel = cmdArg.toLowerCase() === "default" ? undefined : cmdArg
        await writeTelegramConfig({ ...config, workdir, model: currentModel }).catch(() => {})
        await sendLongMessage(
          config.botToken,
          chatId,
          `🧠 เปลี่ยน Model เป็น: ${currentModel ?? "default"} เรียบร้อยครับ`,
        )
        return
      }

      if (cmdToken === "/cmd") {
        if (!cmdArg) {
          await sendLongMessage(
            config.botToken,
            chatId,
            "💡 วิธีใช้งาน: /cmd <คำสั่ง>\nเช่น /cmd dir หรือ /cmd git status",
          )
          return
        }
        void runShellCommand(chatId, cmdArg)
        return
      }

      if (cmdToken.startsWith("/")) {
        await sendLongMessage(
          config.botToken,
          chatId,
          `ℹ️ ไม่พบคำสั่ง ${cmdToken} — พิมพ์ /help เพื่อดูคำสั่งทั้งหมด`,
        )
        return
      }

      await tgApi(config.botToken, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {})
      void runAgentPrompt(chatId, rawText, attachedFile)
    }

    let offset = 0
    process.stdout.write(`CoreMindCode Telegram Bot listening (workdir: ${workdir}, pid: ${process.pid})...\n`)

    while (true) {
      try {
        const res = await tgApi<TgUpdate[]>(config.botToken, "getUpdates", {
          offset,
          timeout: 30,
          allowed_updates: ["message"],
        })
        if (!res.ok || !Array.isArray(res.result)) {
          await new Promise((r) => setTimeout(r, 3000))
          continue
        }

        for (const update of res.result) {
          offset = update.update_id + 1
          if (update.message) {
            void handleMessage(update.message).catch((err) => {
              process.stderr.write(`Error handling Telegram message: ${String(err)}\n`)
            })
          }
        }
      } catch {
        await new Promise((r) => setTimeout(r, 3000))
      }
    }
  }),
)
