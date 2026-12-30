export * as Wiki from "./wiki.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option } from "effect"
import path from "path"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { Location } from "./location.js"
import { Environment } from "./environment/index.js"

export interface Workspace {
  readonly root: string
  readonly indexFile: string
  readonly schemaFile?: string
  readonly logFile: string
  readonly inboxDir: string
  readonly archiveDir: string
  readonly bootstrapped?: boolean
}

export interface Interface {
  readonly findWorkspace: () => Effect.Effect<Option.Option<Workspace>>
  readonly ensureWorkspace: () => Effect.Effect<Option.Option<Workspace>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Wiki") {}

const SECRET_PATTERNS: ReadonlyArray<{ readonly label: string; readonly re: RegExp }> = [
  { label: "GitHub PAT", re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { label: "API Key (sk-)", re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: "Telegram Bot Token", re: /\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/ },
  { label: "Private Key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "Hardcoded Secret", re: /(?:api[_-]?key|password|secret)\s*[:=]\s*['"]?[A-Za-z0-9_-]{16,}/i },
]

export function detectSecret(text: string): string | undefined {
  for (const { label, re } of SECRET_PATTERNS) {
    if (re.test(text)) return label
  }
  return undefined
}

const DEFAULT_SCHEMA = `# LLM Wiki Schema (Auto-Managed by CoreMindCode)

This directory stores persistent long-term memory across sessions and projects.

## Structure
- \`index.md\` — Master catalog read at the start of every session.
- \`policies/\` — User preferences, standing rules, and coding/workflow habits.
- \`projects/\` — Per-project architecture, stack, key commands, and active state.
- \`entities/\` — Tools, machines, services, and recurring environment details.
- \`references/\` — Useful links, calendars, and reusable docs.
- \`log.md\` — Chronological operation log.
- \`../raw/inbox/\` — Quick auto-captured notes waiting to be compiled into structured pages.
- \`../raw/archive/\` — Processed raw notes kept for traceability.

## Rules
1. Never store secrets (API keys, passwords, tokens, PATs, private keys).
2. Keep pages concise, factual, and updated rather than duplicating notes.
3. Always keep \`index.md\` in sync with every page in \`policies/\`, \`projects/\`, \`entities/\`, and \`references/\`.
`

const DEFAULT_INDEX = `# LLM Wiki Index

> Auto-managed long-term memory for CoreMindCode. Read this catalog first, then open only relevant pages.

## Policies & Preferences
<!-- User rules, coding style, communication and workflow preferences -->

## Projects
<!-- Project overviews, tech stack, commands, and key decisions -->

## Entities & Tools
<!-- Machines, services, integrations, and recurring environment notes -->

## References
<!-- Helpful links, guides, and external references -->
`

const DEFAULT_LOG = `# LLM Wiki Operation Log

| Date | Machine / Agent | Op | Summary |
|------|-----------------|----|---------|
`

export function buildWorkspacePaths(candidate: string, hasSchema: boolean, rawInboxExists: boolean): Workspace {
  const rootDir = path.dirname(candidate)
  const rawInbox = path.join(rootDir, "raw", "inbox")
  const rawArchive = path.join(rootDir, "raw", "archive")
  const localInbox = path.join(candidate, "inbox")
  const localArchive = path.join(candidate, "archive")
  return {
    root: candidate,
    indexFile: path.join(candidate, "index.md"),
    schemaFile: hasSchema ? path.join(candidate, "SCHEMA.md") : undefined,
    logFile: path.join(candidate, "log.md"),
    inboxDir: rawInboxExists ? rawInbox : localInbox,
    archiveDir: rawInboxExists ? rawArchive : localArchive,
  }
}

export async function bootstrapWikiAt(baseDir: string, fsOps: {
  ensureDir: (dir: string) => Promise<void>
  exists: (p: string) => Promise<boolean>
  writeText: (p: string, text: string) => Promise<void>
}): Promise<Workspace> {
  const wikiDir = path.join(baseDir, "wiki")
  const rawInbox = path.join(baseDir, "raw", "inbox")
  const rawArchive = path.join(baseDir, "raw", "archive")

  await fsOps.ensureDir(wikiDir)
  for (const sub of ["policies", "projects", "entities", "references"]) {
    await fsOps.ensureDir(path.join(wikiDir, sub))
  }
  await fsOps.ensureDir(rawInbox)
  await fsOps.ensureDir(rawArchive)

  const indexFile = path.join(wikiDir, "index.md")
  const schemaFile = path.join(wikiDir, "SCHEMA.md")
  const logFile = path.join(wikiDir, "log.md")
  const today = new Date().toISOString().slice(0, 10)

  if (!(await fsOps.exists(schemaFile))) {
    await fsOps.writeText(schemaFile, DEFAULT_SCHEMA)
  }
  if (!(await fsOps.exists(indexFile))) {
    await fsOps.writeText(indexFile, DEFAULT_INDEX)
  }
  if (!(await fsOps.exists(logFile))) {
    await fsOps.writeText(
      logFile,
      `${DEFAULT_LOG}| ${today} | local / coremindcode | init | Auto-initialized default LLM Wiki workspace. |\n`,
    )
  }

  return {
    root: wikiDir,
    indexFile,
    schemaFile,
    logFile,
    inboxDir: rawInbox,
    archiveDir: rawArchive,
    bootstrapped: true,
  }
}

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
          const rawInbox = path.join(path.dirname(candidate), "raw", "inbox")
          const rawInboxExists = yield* fs.exists(rawInbox)
          return Option.some<Workspace>(buildWorkspacePaths(candidate, hasSchema, rawInboxExists))
        }
      }

      return Option.none()
    })

    const ensureWorkspace = Effect.fn("Wiki.ensureWorkspace")(function* () {
      if (Option.isSome(environment) && !environment.value.local) {
        return Option.none()
      }

      const existing = yield* findWorkspace()
      if (Option.isSome(existing)) return existing

      // Auto-bootstrap zero-config personal wiki at ~/.coremindcode/wiki
      const baseDir = path.join(global.home, ".coremindcode")
      const encoder = new TextEncoder()
      const ws = yield* Effect.promise(() =>
        bootstrapWikiAt(baseDir, {
          ensureDir: (dir) => Effect.runPromise(fs.ensureDir(dir)),
          exists: (p) => Effect.runPromise(fs.exists(p)),
          writeText: (p, text) => Effect.runPromise(fs.writeFile(p, encoder.encode(text))),
        }),
      ).pipe(Effect.catchCause(() => Effect.succeed(undefined)))

      return ws ? Option.some(ws) : Option.none()
    })

    return Service.of({
      findWorkspace,
      ensureWorkspace,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Global.node, FSUtil.node, Location.node],
})
