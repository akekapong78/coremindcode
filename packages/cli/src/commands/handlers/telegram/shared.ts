import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

export interface TelegramConfig {
  botToken: string
  allowedChatIds: number[]
  workdir: string
  model?: string
  timeoutSec?: number
}

export function telegramDir() {
  return path.join(os.homedir(), ".coremindcode")
}

export function telegramConfigPath() {
  return path.join(telegramDir(), "telegram.json")
}

export function telegramPidPath() {
  return path.join(telegramDir(), "telegram.pid")
}

export function telegramLogPath() {
  return path.join(telegramDir(), "telegram-bot.log")
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function readRunningTelegramPid(): Promise<number | undefined> {
  try {
    const raw = await fs.readFile(telegramPidPath(), "utf8")
    const pid = Number(raw.trim())
    if (isPidAlive(pid)) return pid
  } catch {}
  return undefined
}

const WINDOWS_TASK_NAME = "CoreMindCode-TelegramBot"
const MACOS_LABEL = "com.coremindcode.telegram"
const LINUX_SERVICE = "coremindcode-telegram.service"

function isBunRuntime(): boolean {
  const base = path.basename(process.execPath).toLowerCase()
  return base === "bun" || base === "bun.exe"
}

export function getCliCommandArgs(extra: string[]): string[] {
  const isScript =
    isBunRuntime() &&
    Boolean(process.argv[1]?.endsWith(".ts") || process.argv[1]?.endsWith(".js"))
  return isScript ? [process.argv[1], ...extra] : extra
}

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

export async function ensureAutoStart(): Promise<{ ok: boolean; detail: string }> {
  const exe = process.execPath
  const args = getCliCommandArgs(["telegram", "start", "--foreground"])

  if (process.platform === "win32") {
    const quoteArg = (a: string) => (a.includes(" ") ? `"${a}"` : a)
    const headlessArgs = ["--headless", quoteArg(exe), ...args.map(quoteArg)].join(" ")
    const psScript = [
      `$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ${psSingleQuote(headlessArgs)} -WorkingDirectory ${psSingleQuote(os.homedir())}`,
      `$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME`,
      `$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 0) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries`,
      `Unregister-ScheduledTask -TaskName ${psSingleQuote(WINDOWS_TASK_NAME)} -Confirm:$false -ErrorAction SilentlyContinue`,
      `Register-ScheduledTask -TaskName ${psSingleQuote(WINDOWS_TASK_NAME)} -Action $action -Trigger $trigger -Settings $settings -Description 'CoreMindCode Telegram Remote Bot (Windowless)' | Out-Null`,
    ].join("; ")

    const res = spawnSync("powershell", ["-NoProfile", "-Command", psScript], {
      encoding: "utf8",
      windowsHide: true,
    })
    if (res.status === 0) {
      return { ok: true, detail: `Task Scheduler '${WINDOWS_TASK_NAME}'` }
    }
    return { ok: false, detail: (res.stderr || res.stdout || "Register-ScheduledTask failed").trim() }
  }

  if (process.platform === "darwin") {
    const plistDir = path.join(os.homedir(), "Library", "LaunchAgents")
    const plistPath = path.join(plistDir, `${MACOS_LABEL}.plist`)
    const programArgs = [exe, ...getCliCommandArgs(["telegram", "start", "--foreground"])]
      .map((a) => `    <string>${a}</string>`)
      .join("\n")
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${MACOS_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${programArgs}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${telegramLogPath()}</string>
  <key>StandardErrorPath</key>
  <string>${telegramLogPath()}</string>
</dict>
</plist>
`
    await fs.mkdir(plistDir, { recursive: true })
    await fs.writeFile(plistPath, plist, "utf8")
    spawnSync("launchctl", ["unload", plistPath], { encoding: "utf8" })
    const res = spawnSync("launchctl", ["load", "-w", plistPath], { encoding: "utf8" })
    if (res.status === 0) {
      return { ok: true, detail: `LaunchAgent '${MACOS_LABEL}'` }
    }
    return { ok: false, detail: (res.stderr || res.stdout || "launchctl failed").trim() }
  }

  if (process.platform === "linux") {
    const unitDir = path.join(os.homedir(), ".config", "systemd", "user")
    const unitPath = path.join(unitDir, LINUX_SERVICE)
    const execStart = [exe, ...getCliCommandArgs(["telegram", "start", "--foreground"])]
      .map((a) => (a.includes(" ") ? `"${a}"` : a))
      .join(" ")
    const unit = `[Unit]
Description=CoreMindCode Telegram Remote Bot
After=network-online.target

[Service]
Type=simple
ExecStart=${execStart}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
`
    await fs.mkdir(unitDir, { recursive: true })
    await fs.writeFile(unitPath, unit, "utf8")
    spawnSync("systemctl", ["--user", "daemon-reload"], { encoding: "utf8" })
    const res = spawnSync("systemctl", ["--user", "enable", LINUX_SERVICE], { encoding: "utf8" })
    if (res.status === 0) {
      return { ok: true, detail: `systemd user service '${LINUX_SERVICE}'` }
    }
    return { ok: false, detail: (res.stderr || res.stdout || "systemctl failed").trim() }
  }

  return { ok: false, detail: `Unsupported platform: ${process.platform}` }
}

export function startWindowsScheduledTask(): boolean {
  if (process.platform !== "win32") return false
  const res = spawnSync(
    "powershell",
    ["-NoProfile", "-Command", `Start-ScheduledTask -TaskName ${psSingleQuote(WINDOWS_TASK_NAME)}`],
    { encoding: "utf8", windowsHide: true },
  )
  return res.status === 0
}

export function spawnHiddenWindows(exe: string, args: string[], workdir: string): number | undefined {
  if (process.platform !== "win32") return undefined
  const quoteArg = (a: string) => (a.includes(" ") ? `"${a}"` : a)
  const cmdLine = [quoteArg(exe), ...args.map(quoteArg)].join(" ")
  const psScript = [
    `$startup = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly`,
    `$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psSingleQuote(cmdLine)}; CurrentDirectory = ${psSingleQuote(workdir)}; ProcessStartupInformation = $startup }`,
    `if ($res.ReturnValue -eq 0) { Write-Output $res.ProcessId } else { exit 1 }`,
  ].join("; ")
  const res = spawnSync("powershell", ["-NoProfile", "-Command", psScript], {
    encoding: "utf8",
    windowsHide: true,
  })
  if (res.status !== 0) return undefined
  const pid = Number((res.stdout || "").trim())
  return Number.isFinite(pid) && pid > 0 ? pid : undefined
}

export async function isAutoStartEnabled(): Promise<boolean> {
  if (process.platform === "win32") {
    const res = spawnSync("schtasks", ["/Query", "/TN", WINDOWS_TASK_NAME], {
      encoding: "utf8",
      windowsHide: true,
    })
    return res.status === 0
  }
  if (process.platform === "darwin") {
    const plistPath = path.join(os.homedir(), "Library", "LaunchAgents", `${MACOS_LABEL}.plist`)
    return fs.access(plistPath).then(
      () => true,
      () => false,
    )
  }
  if (process.platform === "linux") {
    const res = spawnSync("systemctl", ["--user", "is-enabled", LINUX_SERVICE], { encoding: "utf8" })
    return res.status === 0
  }
  return false
}

export async function readTelegramConfig(): Promise<TelegramConfig | undefined> {
  try {
    const raw = await fs.readFile(telegramConfigPath(), "utf8")
    const parsed = JSON.parse(raw) as Partial<TelegramConfig>
    if (!parsed.botToken || !Array.isArray(parsed.allowedChatIds)) return undefined
    return {
      botToken: parsed.botToken,
      allowedChatIds: parsed.allowedChatIds.map(Number).filter(Number.isFinite),
      workdir: parsed.workdir || process.cwd(),
      model: parsed.model,
      timeoutSec:
        typeof parsed.timeoutSec === "number" && Number.isFinite(parsed.timeoutSec) && parsed.timeoutSec >= 60
          ? parsed.timeoutSec
          : undefined,
    }
  } catch {
    return undefined
  }
}

export async function writeTelegramConfig(config: TelegramConfig) {
  await fs.mkdir(telegramDir(), { recursive: true })
  await fs.writeFile(telegramConfigPath(), JSON.stringify(config, null, 2) + "\n", "utf8")
}

export async function tgApi<T = unknown>(
  botToken: string,
  method: string,
  body?: Record<string, unknown>,
  timeoutMs = 35_000,
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    return (await res.json()) as { ok: boolean; result?: T; description?: string }
  } finally {
    clearTimeout(timer)
  }
}

export async function sendLongMessage(botToken: string, chatId: number, text: string) {
  const clean = text.trim() || "(empty response)"
  const chunkSize = 4000
  for (let i = 0; i < clean.length; i += chunkSize) {
    await tgApi(botToken, "sendMessage", {
      chat_id: chatId,
      text: clean.slice(i, i + chunkSize),
    })
  }
}

export async function sendPhotoFile(botToken: string, chatId: number, photoPath: string, caption?: string) {
  try {
    const bytes = await fs.readFile(photoPath)
    const form = new FormData()
    form.append("chat_id", String(chatId))
    if (caption) form.append("caption", caption.slice(0, 1024))
    form.append("photo", new Blob([bytes]), path.basename(photoPath))
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
      method: "POST",
      body: form,
    })
    return (await res.json()) as { ok: boolean; description?: string }
  } catch {
    return { ok: false }
  }
}

export async function sendLinkedImages(botToken: string, chatId: number, text: string) {
  if (!text) return
  const seen = new Set<string>()
  const imgExt = /\.(?:png|jpe?g|webp)$/i

  const candidates: Array<{ file: string; caption?: string }> = []
  for (const m of text.matchAll(/\[([^\]]*)\]\((?:file:\/\/\/|file:\/\/)?([^)\s]+)\)/gi)) {
    let raw = (m[2] ?? "").split("#")[0].replace(/%20/g, " ")
    if (/^\/[A-Za-z]:/.test(raw)) raw = raw.slice(1)
    if (imgExt.test(raw)) candidates.push({ file: path.normalize(raw), caption: m[1] || undefined })
  }
  for (const m of text.matchAll(/([A-Za-z]:[\\/][^\s<>"'()]+?\.(?:png|jpe?g|webp))/gi)) {
    candidates.push({ file: path.normalize(m[1]) })
  }
  for (const m of text.matchAll(/(?:^|[\s(`"'])(\/(?:Users|home|tmp|var|opt)[^\s<>"'()]+?\.(?:png|jpe?g|webp))/gi)) {
    candidates.push({ file: path.normalize(m[1]) })
  }

  for (const item of candidates) {
    if (seen.has(item.file)) continue
    try {
      const stat = await fs.stat(item.file)
      if (!stat.isFile()) continue
      seen.add(item.file)
      await sendPhotoFile(botToken, chatId, item.file, item.caption ?? path.basename(item.file))
    } catch {}
  }
}

export async function downloadTelegramFile(
  botToken: string,
  fileId: string,
  destDir: string,
  originalName?: string,
): Promise<string | undefined> {
  try {
    const info = await tgApi<{ file_path?: string }>(botToken, "getFile", { file_id: fileId }, 15_000)
    const filePath = info.result?.file_path
    if (!info.ok || !filePath) return undefined

    const res = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`)
    if (!res.ok) return undefined

    await fs.mkdir(destDir, { recursive: true })
    const ext = path.extname(originalName || filePath) || ".bin"
    const base = originalName
      ? path
          .basename(originalName, path.extname(originalName))
          .replace(/[\\/*?:"<>|\s]+/g, "_")
          .slice(0, 40)
      : "tg_file"
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
    const localPath = path.join(destDir, `${base}_${stamp}${ext}`)
    const buf = Buffer.from(await res.arrayBuffer())
    await fs.writeFile(localPath, buf)
    return localPath
  } catch {
    return undefined
  }
}
