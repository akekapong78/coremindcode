import { Effect } from "effect"
import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/effect/service"
import { Commands } from "../commands"
import { listEnvSecrets, runCoreMindEnv } from "../../coremind/env"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"

export default Runtime.handler(
  Commands.commands.env,
  Effect.fn("cli.env")(function* (input: Runtime.Input<typeof Commands.commands.env>) {
    const { endpoint } = yield* ServerConnection.resolve()
    const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
    if (input.list) {
      yield* Effect.promise(() => listEnvSecrets(client))
      return
    }
    yield* Effect.promise(() => runCoreMindEnv(client))
  }),
)
