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
    "## Smart Automatic Long-Term Memory (LLM Wiki)",
    `Shared memory catalog is active at: \`${summary.root}\``,
    "- **Recall First:** Read the `index.md` catalog below before asking the user to repeat preferences, paths, or project conventions. Use `wiki_read` or `wiki_query` to load specific pages on demand — never load the whole directory.",
    "- **Effortless Auto-Memory (Beginner-Friendly):** Automatically remember durable user preferences, standing rules, recurring commands, and reusable fixes via `wiki_capture` (quick inbox note) or `wiki_upsert` (direct structured page + `index.md` update). Do NOT ask the user to manage wiki files manually or explain internal wiki plumbing unless asked.",
    "- **Auto Project Mapping:** When working in a repository/project for the first time and no `projects/<project-slug>.md` exists in `index.md`, once you understand its stack, folder layout, and run/build/test commands, save a concise project summary via `wiki_upsert` (`category: 'projects'`) so future sessions are immediately smart about this codebase.",
    "- **Strict Secret Guard:** NEVER store API keys, passwords, tokens, PATs, or private keys in the wiki.",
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
        const workspaceOpt = yield* wiki.ensureWorkspace()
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
            changed: (_prev, curr) => render(curr),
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
