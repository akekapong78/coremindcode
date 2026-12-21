import { Effect } from "effect"
import fs from "node:fs/promises"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { readTelegramConfig, telegramConfigPath, telegramPidPath } from "./shared"

function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export default Runtime.handler(Commands.commands.telegram.commands.status, () =>
  Effect.promise(async () => {
    const config = await readTelegramConfig()
    if (!config) {
      process.stdout.write('Telegram bot: not configured (run "coremindcode telegram setup")\n')
      return
    }
    let pid: number | undefined
    try {
      const raw = await fs.readFile(telegramPidPath(), "utf8")
      const parsed = Number(raw.trim())
      if (Number.isFinite(parsed) && isAlive(parsed)) pid = parsed
    } catch {}

    process.stdout.write(`Config: ${telegramConfigPath()}\n`)
    process.stdout.write(`Workdir: ${config.workdir}\n`)
    process.stdout.write(`Allowed Chat IDs: ${config.allowedChatIds.join(", ")}\n`)
    process.stdout.write(`Status: ${pid ? `running (PID ${pid})` : "stopped"}\n`)
  }),
)
