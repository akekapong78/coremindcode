import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { runCoreMindOnboarding } from "../../coremind/config"

export default Runtime.handler(Commands.commands.setup, () =>
  Effect.promise(async () => {
    await runCoreMindOnboarding(true)
  }),
)
