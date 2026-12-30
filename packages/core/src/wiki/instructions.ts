export * as WikiInstructions from "./instructions.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { Instructions } from "../instructions/index.js"
import { Wiki } from "../wiki.js"
import { FSUtil } from "@opencode/util/fs-util"

const Summary = Schema.Struct({
  root: Schema.String,
  indexContent: Schema.String,
})
type Summary = typeof Summary.Type

const render = (summary?: Summary) => {
  if (!summary) return ""
  return [
    "## Shared Cross-Session Long-Term Memory (LLM Wiki)",
    `Authoritative shared memory catalog is active at: \`${summary.root}\``,
    "- **Navigation Rule:** Read `index.md` first. Do NOT guess file names or load entire directories.",
    "- **On-Demand Context:** Query specific wiki topics or read specific wiki files via `wiki_query` or `wiki_read` tools.",
    "- **Auto-Capture:** Whenever the user gives a new rule, preference, bug fix, or project fact, capture it via `wiki_capture`.",
    "",
    "### Catalog Index (`wiki/index.md`):",
    "```markdown",
    summary.indexContent.trim(),
    "```",
  ].join("\n")
}

export interface Interface {
  readonly load: () => Effect.Effect<Instructions.List>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/WikiInstructions") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const wiki = yield* Wiki.Service
    const fs = yield* FSUtil.Service

    return Service.of({
      load: Effect.fn("WikiInstructions.load")(function* () {
        const workspaceOpt = yield* wiki.findWorkspace()
        if (Option.isNone(workspaceOpt)) {
          return Instructions.make<Summary | undefined>({
            key: Instructions.Key.make("core/wiki-guidance"),
            codec: Schema.toCodecJson(Schema.Union(Summary, Schema.Undefined)),
            read: Effect.succeed(Instructions.removed),
            render: {
              initial: () => "",
              changed: () => "",
              removed: () => "",
            },
          })
        }

        const workspace = workspaceOpt.value
        let content = ""
        try {
          const raw = yield* fs.readFile(workspace.indexFile)
          content = new TextDecoder().decode(raw)
        } catch {
          content = "# LLM Wiki (index.md unreadable)"
        }

        const summary: Summary = {
          root: workspace.root,
          indexContent: content,
        }

        return Instructions.make<Summary>({
          key: Instructions.Key.make("core/wiki-guidance"),
          codec: Schema.toCodecJson(Summary),
          read: Effect.succeed(summary),
          render: {
            initial: render,
            changed: (prev, curr) => render(curr),
            removed: () => "LLM Wiki is no longer available.",
          },
        })
      }),
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Wiki.node, FSUtil.node],
})
