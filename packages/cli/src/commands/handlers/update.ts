import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { runCoreMindUpdate } from "../../coremind/update"

export default Runtime.handler(Commands.commands.update, (input) =>
  Effect.promise(async () => {
    await runCoreMindUpdate({ checkOnly: input.check })
  }),
)
