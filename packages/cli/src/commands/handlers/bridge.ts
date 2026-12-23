import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { runCoreMindBridge } from "../../coremind/bridge"

export default Runtime.handler(Commands.commands.bridge, (input) =>
  Effect.promise(async () => {
    await runCoreMindBridge(input.url)
  }),
)
