export * as WikiLifecyclePlugin from "./wiki-lifecycle.js"

import { define } from "@opencode/plugin/effect/plugin"
import { AbsolutePath } from "@opencode/schema/schema"
import { Global } from "@opencode/util/global"
import { Cause, Clock, Effect, Option, Schema, Semaphore } from "effect"
import fsNode from "node:fs/promises"
import { Environment } from "../environment/index.js"
import { Wiki } from "../wiki.js"

const STATE_KEY = "state/wiki-lifecycle"
const COMPILE_INTERVAL_MS = 6 * 60 * 60 * 1000 // at most once every 6 hours when inbox has pending notes
export const WIKI_COMPILE_METADATA_KEY = "wikiAutoCompile"

const State = Schema.Struct({
  last: Schema.Finite,
})
const decodeState = Schema.decodeUnknownOption(State)

const locks = new Map<string, Semaphore.Semaphore>()
const lockFor = (root: string) => {
  const existing = locks.get(root)
  if (existing) return existing
  const created = Semaphore.makeUnsafe(1)
  locks.set(root, created)
  return created
}

const compilePrompt = (root: string, pendingFiles: string[]) =>
  [
    "Background automatic LLM Wiki compilation. Nobody is watching; do NOT ask questions.",
    `Wiki root: ${root}`,
    `Pending raw/inbox notes (${pendingFiles.length}): ${pendingFiles.join(", ")}`,
    "",
    "Steps:",
    "1. Call `wiki_ingest` with `{ action: 'list' }` and read the pending inbox notes.",
    "2. For each pending note, merge or create the clean structured page using `wiki_upsert` (`policies` / `projects` / `entities` / `references`). Skip throwaway noise and NEVER store secrets/tokens/passwords.",
    "3. Archive every processed inbox file using `wiki_ingest` with `{ action: 'archive', filename }`.",
    "4. Finish with a concise 1-paragraph summary of what was compiled.",
  ].join("\n")

export const Plugin = define({
  id: "opencode.wiki-lifecycle",
  effect: Effect.fn("WikiLifecyclePlugin")(function* (ctx) {
    const environment = yield* Effect.serviceOption(Environment.Service)
    if (Option.isSome(environment) && !environment.value.local) return

    const wiki = yield* Wiki.Service
    const global = yield* Global.Service

    // Ensure zero-config wiki workspace exists immediately on startup (new & updated machines)
    const workspaceOpt = yield* wiki.ensureWorkspace().pipe(Effect.catchCause(() => Effect.succeed(Option.none())))
    if (Option.isNone(workspaceOpt)) return
    const workspace = workspaceOpt.value

    const tick = lockFor(workspace.root).withPermit(
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const state = decodeState(yield* ctx.storage.get(STATE_KEY)).pipe(Option.getOrUndefined)
        if (state && now - state.last < COMPILE_INTERVAL_MS) return

        const entries = yield* Effect.promise(() => fsNode.readdir(workspace.inboxDir).catch(() => [] as string[]))
        const pending = entries.filter((f) => f.toLowerCase().endsWith(".md") && f.toLowerCase() !== "readme.md")
        if (pending.length === 0) return

        const created = yield* ctx.session.create({
          title: "LLM Wiki Auto-Compile",
          location: { directory: AbsolutePath.make(global.home) },
          metadata: { [WIKI_COMPILE_METADATA_KEY]: true },
        })
        yield* ctx.session.update({ sessionID: created.id, archived: true })
        yield* ctx.session.prompt({
          sessionID: created.id,
          text: compilePrompt(workspace.root, pending),
          delivery: "queue",
        })
        yield* ctx.storage.set(STATE_KEY, { last: now })
      }),
    ).pipe(
      Effect.catchCauseIf(
        (cause) => !Cause.hasInterrupts(cause),
        (cause) => Effect.logWarning("wiki lifecycle auto-compile failed", { cause }),
      ),
    )

    // Check 2 minutes after startup, then hourly (only triggers LLM if inbox is non-empty and >= 6h elapsed)
    yield* Effect.sleep("2 minutes").pipe(
      Effect.andThen(tick.pipe(Effect.andThen(Effect.sleep("1 hour")), Effect.forever)),
      Effect.forkScoped,
    )
  }),
})
