import { Effect } from "effect"
import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { readTelegramConfig, sendLongMessage, telegramDir, telegramPidPath, tgApi } from "./shared"

interface TgUpdate {
  update_id: number
  message?: {
    message_id: number
    chat: { id: number }
    text?: string
  }
}

function runPrompt(workdir: string, prompt: string, model?: string): Promise<string> {
  return new Promise((resolve) => {
    const isBunScript = process.argv[1]?.endsWith(".ts") || process.argv[1]?.endsWith(".js")
    const args = isBunScript ? [process.argv[1], "run"] : ["run"]
    if (model) args.push("--model", model)
    args.push(prompt)

    const child = spawn(process.execPath, args, {
      cwd: workdir,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    })

    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk)
    })
    child.on("close", (code) => {
      if (stdout.trim()) return resolve(stdout.trim())
      if (stderr.trim()) return resolve(`[exit ${code ?? 1}]\n${stderr.trim()}`)
      resolve(`(completed with exit code ${code ?? 0})`)
    })
    child.on("error", (err) => {
      resolve(`Failed to run coremindcode: ${err.message}`)
    })
  })
}

export default Runtime.handler(Commands.commands.telegram.commands.start, () =>
  Effect.promise(async () => {
    const config = await readTelegramConfig()
    if (!config) {
      process.stderr.write('Telegram is not configured yet. Run "coremindcode telegram setup" first.\n')
      process.exitCode = 1
      return
    }

    await fs.mkdir(telegramDir(), { recursive: true })
    await fs.writeFile(telegramPidPath(), String(process.pid), "utf8")

    const cleanup = async () => {
      await fs.rm(telegramPidPath(), { force: true }).catch(() => {})
    }
    process.on("SIGINT", () => {
      void cleanup().finally(() => process.exit(0))
    })
    process.on("SIGTERM", () => {
      void cleanup().finally(() => process.exit(0))
    })

    let workdir = config.workdir
    let offset = 0
    process.stdout.write(`CoreMindCode Telegram Bot listening (workdir: ${workdir})...\n`)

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
          const msg = update.message
          if (!msg?.text) continue
          const chatId = msg.chat.id
          if (!config.allowedChatIds.includes(chatId)) {
            await sendLongMessage(config.botToken, chatId, `Unauthorized Chat ID: ${chatId}`)
            continue
          }

          const text = msg.text.trim()
          if (text === "/start" || text === "/help") {
            await sendLongMessage(
              config.botToken,
              chatId,
              [
                "CoreMindCode Telegram Remote",
                `Workdir: ${workdir}`,
                "",
                "Commands:",
                "/pwd - แสดงโฟลเดอร์ปัจจุบัน",
                "/cd <path> - เปลี่ยนโฟลเดอร์ทำงาน",
                "/status - ตรวจสอบสถานะบอท",
                "หรือพิมพ์คำสั่งงานเขียนโค้ดได้เลย",
              ].join("\n"),
            )
            continue
          }

          if (text === "/pwd") {
            await sendLongMessage(config.botToken, chatId, `Workdir: ${workdir}`)
            continue
          }

          if (text === "/status") {
            await sendLongMessage(config.botToken, chatId, `Online (PID: ${process.pid})\nWorkdir: ${workdir}`)
            continue
          }

          if (text.startsWith("/cd ")) {
            const target = path.resolve(workdir, text.slice(4).trim())
            try {
              const stat = await fs.stat(target)
              if (stat.isDirectory()) {
                workdir = target
                await sendLongMessage(config.botToken, chatId, `Changed workdir to: ${workdir}`)
              } else {
                await sendLongMessage(config.botToken, chatId, `Not a directory: ${target}`)
              }
            } catch {
              await sendLongMessage(config.botToken, chatId, `Directory not found: ${target}`)
            }
            continue
          }

          await tgApi(config.botToken, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {})
          const output = await runPrompt(workdir, text, config.model)
          await sendLongMessage(config.botToken, chatId, output)
        }
      } catch {
        await new Promise((r) => setTimeout(r, 3000))
      }
    }
  }),
)
