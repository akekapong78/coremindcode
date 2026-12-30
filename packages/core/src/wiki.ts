export * as Wiki from "./wiki.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema } from "effect"
import path from "path"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { Location } from "./location.js"
import { Environment } from "./environment/index.js"

export interface Workspace {
  readonly root: string
  readonly indexFile: string
  readonly schemaFile?: string
  readonly inboxDir: string
}

export interface Interface {
  readonly findWorkspace: () => Effect.Effect<Option.Option<Workspace>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Wiki") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const fs = yield* FSUtil.Service
    const location = yield* Location.Service
    const environment = yield* Effect.serviceOption(Environment.Service)

    const findWorkspace = Effect.fn("Wiki.findWorkspace")(function* () {
      if (Option.isSome(environment) && !environment.value.local) {
        return Option.none()
      }

      // Priority search paths:
      // 1. Current workspace / project wiki: .opencode/wiki or wiki
      // 2. User home shared wiki: ~/claude-skill/wiki, ~/.claude/wiki, ~/.coremindcode/wiki
      const candidates = [
        path.join(location.directory, ".opencode", "wiki"),
        path.join(location.directory, "wiki"),
        path.join(global.home, "claude-skill", "wiki"),
        path.join(global.home, ".claude", "wiki"),
        path.join(global.home, ".coremindcode", "wiki"),
      ]

      for (const candidate of candidates) {
        const indexFile = path.join(candidate, "index.md")
        const exists = yield* fs.exists(indexFile)
        if (exists) {
          const schemaFile = path.join(candidate, "SCHEMA.md")
          const hasSchema = yield* fs.exists(schemaFile)
          const rootDir = path.dirname(candidate)
          // inbox is typically sibling raw/inbox or inside candidate/inbox
          const rawInbox = path.join(rootDir, "raw", "inbox")
          const localInbox = path.join(candidate, "inbox")
          const inboxDir = (yield* fs.exists(rawInbox)) ? rawInbox : localInbox

          return Option.some<Workspace>({
            root: candidate,
            indexFile,
            schemaFile: hasSchema ? schemaFile : undefined,
            inboxDir,
          })
        }
      }

      return Option.none()
    })

    return Service.of({
      findWorkspace,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Global.node, FSUtil.node, Location.node],
})
