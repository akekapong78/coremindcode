import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import {
  isAutoStartEnabled,
  readRunningTelegramPid,
  readTelegramConfig,
  telegramConfigPath,
  telegramLogPath,
} from "./shared"

export default Runtime.handler(Commands.commands.telegram.commands.status, () =>
  Effect.promise(async () => {
    const config = await readTelegramConfig()
    if (!config) {
      process.stdout.write('Telegram bot: not configured (run "coremindcode telegram setup")\n')
      return
    }
    const pid = await readRunningTelegramPid()
    const autoStart = await isAutoStartEnabled()

    process.stdout.write(`Config: ${telegramConfigPath()}\n`)
    process.stdout.write(`Workdir: ${config.workdir}\n`)
    process.stdout.write(`Allowed Chat IDs: ${config.allowedChatIds.join(", ")}\n`)
    process.stdout.write(`Log: ${telegramLogPath()}\n`)
    process.stdout.write(`Auto-start on login: ${autoStart ? "enabled" : "disabled"}\n`)
    process.stdout.write(`Status: ${pid ? `running (PID ${pid})` : "stopped"}\n`)
  }),
)
