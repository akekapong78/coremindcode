import { Effect } from "effect"
import { Commands } from "../commands"
import { checkForCoreMindUpdate, normalizeVersion } from "../../coremind/update"
import { Runtime } from "../../framework/runtime"
import { OPENCODE_VERSION } from "../../version"

export default Runtime.handler(Commands.commands.version, () =>
  Effect.promise(async () => {
    const current = normalizeVersion(OPENCODE_VERSION)
    process.stdout.write(`CoreMindCode v${current} (${process.platform}/${process.arch})\n`)

    const check = await checkForCoreMindUpdate({ force: true, currentVersion: current }).catch(() => undefined)
    if (!check) {
      process.stdout.write("Latest release: (unable to reach GitHub Releases)\n")
      return
    }

    if (check.updateAvailable) {
      process.stdout.write(`Latest release: v${check.latest.version} (update available)\n`)
      process.stdout.write(`Run "coremindcode update" to upgrade.\n`)
    } else {
      process.stdout.write(`Latest release: v${check.latest.version} (up to date)\n`)
    }
  }),
)
