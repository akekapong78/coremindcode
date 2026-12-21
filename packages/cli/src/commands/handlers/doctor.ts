import { Effect } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { runCoreMindDoctor } from "../../coremind/doctor"

export default Runtime.handler(Commands.commands.doctor, (input) =>
  Effect.promise(async () => {
    await runCoreMindDoctor({ fix: input.fix })
  }),
)
