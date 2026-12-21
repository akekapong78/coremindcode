import { Effect } from "effect"
import fs from "node:fs/promises"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { telegramPidPath } from "./shared"

export default Runtime.handler(Commands.commands.telegram.commands.stop, () =>
  Effect.promise(async () => {
    try {
      const raw = await fs.readFile(telegramPidPath(), "utf8")
      const pid = Number(raw.trim())
      if (Number.isFinite(pid)) {
        process.kill(pid)
        await fs.rm(telegramPidPath(), { force: true })
        process.stdout.write(`Stopped Telegram bot (PID ${pid})\n`)
        return
      }
    } catch {}
    process.stdout.write("Telegram bot is not running.\n")
  }),
)
