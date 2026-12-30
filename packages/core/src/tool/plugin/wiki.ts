export * as WikiTools from "./wiki.js"

import { ToolFailure } from "@opencode/ai/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { FSUtil } from "@opencode/util/fs-util"
import { Effect, Option, Schema } from "effect"
import fsNode from "node:fs/promises"
import path from "path"
import { Wiki, detectSecret } from "../../wiki.js"

const QueryInput = Schema.Struct({
  query: Schema.String.annotate({
    description: "Keyword, topic, or concept to search within the LLM Wiki catalog and pages.",
  }),
})

const QueryOutput = Schema.Struct({
  matches: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      title: Schema.String,
      preview: Schema.String,
    }),
  ),
})

const ReadInput = Schema.Struct({
  page: Schema.String.annotate({
    description:
      "Relative path or name of the wiki page to read (e.g. 'index.md', 'policies/reference-links-policy.md', or 'projects/my-app.md').",
  }),
})

const ReadOutput = Schema.Struct({
  path: Schema.String,
  content: Schema.String,
})

const CaptureInput = Schema.Struct({
  title: Schema.String.annotate({
    description: "Short title/slug for the memory note (e.g. 'ghg-auth-bypass-rule').",
  }),
  content: Schema.String.annotate({
    description: "Details, decisions, user preferences, or codebase discovery to preserve (NO secrets).",
  }),
  tags: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Optional categorization tags (e.g. ['policy', 'ghg']).",
  }),
})

const CaptureOutput = Schema.Struct({
  savedTo: Schema.String,
  summary: Schema.String,
})

const UpsertInput = Schema.Struct({
  category: Schema.Literals(["policies", "projects", "entities", "references"]).annotate({
    description: "Target wiki folder: policies | projects | entities | references.",
  }),
  slug: Schema.String.annotate({
    description: "Short lowercase kebab-case filename without .md (e.g. 'my-project-overview').",
  }),
  title: Schema.String.annotate({
    description: "Human-readable page title.",
  }),
  summary: Schema.String.annotate({
    description: "Concise 1-line summary for wiki/index.md.",
  }),
  content: Schema.String.annotate({
    description: "Markdown body content of the wiki page (without YAML frontmatter; NO secrets).",
  }),
  tags: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Optional tags list.",
  }),
})

const UpsertOutput = Schema.Struct({
  page: Schema.String,
  indexed: Schema.Boolean,
})

const IngestInput = Schema.Struct({
  action: Schema.Literals(["list", "archive"]).annotate({
    description: "'list' to inspect pending raw/inbox/*.md notes, or 'archive' to move a compiled note to raw/archive/.",
  }),
  filename: Schema.optionalKey(Schema.String).annotate({
    description: "Required when action='archive': filename inside raw/inbox/ to move to raw/archive/.",
  }),
})

const IngestOutput = Schema.Struct({
  pending: Schema.Array(
    Schema.Struct({
      filename: Schema.String,
      preview: Schema.String,
    }),
  ),
  archived: Schema.optionalKey(Schema.String),
})

const SECTION_HEADINGS: Record<string, string> = {
  policies: "## Policies",
  projects: "## Projects",
  entities: "## Entities",
  references: "## References",
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "note"
  )
}

function updateIndexEntry(indexText: string, category: string, relPath: string, title: string, summary: string): string {
  const cleanSummary = summary.replace(/\s+/g, " ").trim()
  const newLine = `- [${title}](${relPath}) — ${cleanSummary}`
  const lines = indexText.split(/\r?\n/)

  // Replace existing line if page is already indexed
  const existingIdx = lines.findIndex((line) => line.includes(`(${relPath})`))
  if (existingIdx !== -1) {
    lines[existingIdx] = newLine
    return lines.join("\n")
  }

  // Insert under matching section heading
  const headingPrefix = SECTION_HEADINGS[category] ?? "## References"
  const headingIdx = lines.findIndex((line) => line.trim().startsWith(headingPrefix))
  if (headingIdx !== -1) {
    let insertAt = headingIdx + 1
    while (insertAt < lines.length && !lines[insertAt].trim().startsWith("## ")) {
      insertAt += 1
    }
    while (insertAt > headingIdx + 1 && lines[insertAt - 1].trim() === "") {
      insertAt -= 1
    }
    lines.splice(insertAt, 0, newLine)
    return lines.join("\n")
  }

  // Append new section if missing
  return `${indexText.trimEnd()}\n\n${headingPrefix}\n${newLine}\n`
}

export const Plugin = {
  id: "opencode.tool.wiki",
  effect: Effect.fn("WikiTools.Plugin")(function* (ctx: Context) {
    const wiki = yield* Wiki.Service
    const fs = yield* FSUtil.Service
    const encoder = new TextEncoder()
    const decoder = new TextDecoder()

    yield* ctx.tool.transform((editor) => {
      // 1. wiki_query
      editor.add({
        name: "wiki_query",
        description: "Search topics, policies, entities, and project facts in the shared LLM Wiki memory.",
        input: QueryInput,
        output: QueryOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.ensureWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace available." })
            }
            const workspace = workspaceOpt.value
            const q = input.query.toLowerCase()
            const matches: Array<{ file: string; title: string; preview: string }> = []

            const files = yield* fs.glob(workspace.root, "**/*.md")
            for (const file of files) {
              try {
                const raw = yield* fs.readFile(file)
                const text = decoder.decode(raw)
                if (text.toLowerCase().includes(q)) {
                  const rel = path.relative(workspace.root, file).replace(/\\/g, "/")
                  const firstLine = text.split("\n").find((l) => l.trim().startsWith("#")) ?? rel
                  const preview = text
                    .split("\n")
                    .filter((l) => l.toLowerCase().includes(q))
                    .slice(0, 3)
                    .join(" ... ")
                    .slice(0, 200)

                  matches.push({
                    file: rel,
                    title: firstLine.replace(/^#+\s*/, ""),
                    preview: preview || text.slice(0, 150),
                  })
                }
              } catch {
                // skip unreadable file
              }
            }

            return {
              output: { matches },
              content:
                matches.length === 0
                  ? `No matches found for query "${input.query}" in LLM Wiki.`
                  : `Found ${matches.length} matching page(s):\n` +
                    matches.map((m) => `- [${m.title}] (${m.file}): ${m.preview}`).join("\n"),
            }
          }),
      })

      // 2. wiki_read
      editor.add({
        name: "wiki_read",
        description: "Read an authoritative page or policy document directly from the LLM Wiki.",
        input: ReadInput,
        output: ReadOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.ensureWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace available." })
            }
            const workspace = workspaceOpt.value
            let target = path.isAbsolute(input.page) ? input.page : path.join(workspace.root, input.page)
            if (!target.endsWith(".md") && !target.endsWith(".MD")) {
              target += ".md"
            }

            if (!(yield* fs.exists(target))) {
              return yield* new ToolFailure({
                message: `Wiki page not found: ${input.page}. Use wiki_query to list available pages.`,
              })
            }

            const raw = yield* fs.readFile(target)
            const content = decoder.decode(raw)
            const displayPath = path.relative(workspace.root, target).replace(/\\/g, "/")

            return {
              output: { path: displayPath, content },
              content: `# Wiki Page: ${displayPath}\n\n${content}`,
            }
          }),
      })

      // 3. wiki_capture (conflict-free drop into raw/inbox/)
      editor.add({
        name: "wiki_capture",
        description:
          "Quickly capture new rules, user preferences, codebase discoveries, or decisions into raw/inbox/ for automatic compilation into the LLM Wiki.",
        input: CaptureInput,
        output: CaptureOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const leak = detectSecret(`${input.title}\n${input.content}`)
            if (leak) {
              return yield* new ToolFailure({
                message: `Blocked wiki_capture: detected potential secret (${leak}). Remove secrets before saving to LLM Wiki.`,
              })
            }

            const workspaceOpt = yield* wiki.ensureWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace available to store memory." })
            }
            const workspace = workspaceOpt.value
            yield* fs.ensureDir(workspace.inboxDir)

            const date = new Date().toISOString().slice(0, 10)
            const cleanTitle = slugify(input.title)
            const filename = `${date}-coremind-${cleanTitle}.md`
            const fullPath = path.join(workspace.inboxDir, filename)

            const tagsLine = input.tags && input.tags.length > 0 ? `[${input.tags.join(", ")}]` : "[]"
            const noteContent = [
              "---",
              `date: ${date}`,
              "machine: local",
              "agent: coremindcode",
              "type: note",
              `topic: ${cleanTitle}`,
              `tags: ${tagsLine}`,
              "status: pending",
              "---",
              "",
              `# ${input.title}`,
              "",
              input.content.trim(),
              "",
            ].join("\n")

            yield* fs.writeFile(fullPath, encoder.encode(noteContent))

            return {
              output: { savedTo: fullPath, summary: `Captured note: ${input.title}` },
              content: `Captured memory note to inbox: \`${filename}\`. It will be compiled automatically into the LLM Wiki.`,
            }
          }),
      })

      // 4. wiki_upsert (create/update structured page + auto-update index.md & log.md)
      editor.add({
        name: "wiki_upsert",
        description:
          "Create or update a structured LLM Wiki page under policies/, projects/, entities/, or references/, automatically keeping index.md and log.md in sync.",
        input: UpsertInput,
        output: UpsertOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const leak = detectSecret(`${input.title}\n${input.summary}\n${input.content}`)
            if (leak) {
              return yield* new ToolFailure({
                message: `Blocked wiki_upsert: detected potential secret (${leak}). Remove secrets before saving to LLM Wiki.`,
              })
            }

            const workspaceOpt = yield* wiki.ensureWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace available." })
            }
            const workspace = workspaceOpt.value
            const slug = slugify(input.slug)
            const relPath = `${input.category}/${slug}.md`
            const targetDir = path.join(workspace.root, input.category)
            const targetFile = path.join(targetDir, `${slug}.md`)
            yield* fs.ensureDir(targetDir)

            const date = new Date().toISOString().slice(0, 10)
            const typeMap: Record<string, string> = {
              policies: "policy",
              projects: "project",
              entities: "entity",
              references: "reference",
            }
            const tagsLine = input.tags && input.tags.length > 0 ? `[${input.tags.join(", ")}]` : `[${input.category}]`
            const pageDoc = [
              "---",
              `title: ${input.title}`,
              `type: ${typeMap[input.category] ?? "reference"}`,
              "status: active",
              `tags: ${tagsLine}`,
              `updated: ${date}`,
              "updated_by: coremindcode",
              "sources:",
              "  - coremindcode-session",
              "---",
              "",
              input.content.trim(),
              "",
            ].join("\n")

            yield* fs.writeFile(targetFile, encoder.encode(pageDoc))

            // Update wiki/index.md
            const indexRaw = (yield* fs.exists(workspace.indexFile))
              ? decoder.decode(yield* fs.readFile(workspace.indexFile))
              : "# LLM Wiki Index\n"
            const updatedIndex = updateIndexEntry(indexRaw, input.category, relPath, input.title, input.summary)
            yield* fs.writeFile(workspace.indexFile, encoder.encode(updatedIndex))

            // Append to wiki/log.md
            const logRaw = (yield* fs.exists(workspace.logFile))
              ? decoder.decode(yield* fs.readFile(workspace.logFile))
              : "# LLM Wiki Operation Log\n\n| Date | Machine / Agent | Op | Summary |\n|------|-----------------|----|---------|\n"
            const logEntry = `| ${date} | local / coremindcode | upsert | Updated \`${relPath}\` — ${input.summary.replace(/\|/g, "/").trim()} |\n`
            yield* fs.writeFile(workspace.logFile, encoder.encode(`${logRaw.trimEnd()}\n${logEntry}`))

            return {
              output: { page: relPath, indexed: true },
              content: `Saved \`${relPath}\` and updated \`index.md\` + \`log.md\`.`,
            }
          }),
      })

      // 5. wiki_ingest (list pending inbox notes or archive a compiled note)
      editor.add({
        name: "wiki_ingest",
        description:
          "List pending raw/inbox/*.md notes waiting to be compiled into the wiki, or archive a processed note into raw/archive/.",
        input: IngestInput,
        output: IngestOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.ensureWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace available." })
            }
            const workspace = workspaceOpt.value
            yield* fs.ensureDir(workspace.inboxDir)
            yield* fs.ensureDir(workspace.archiveDir)

            if (input.action === "archive") {
              if (!input.filename) {
                return yield* new ToolFailure({ message: "filename is required when action='archive'." })
              }
              const base = path.basename(input.filename)
              const src = path.join(workspace.inboxDir, base)
              const dst = path.join(workspace.archiveDir, base)
              if (!(yield* fs.exists(src))) {
                return yield* new ToolFailure({ message: `Inbox file not found: ${base}` })
              }
              yield* Effect.promise(() => fsNode.rename(src, dst))
              return {
                output: { pending: [], archived: base },
                content: `Archived \`${base}\` from inbox to archive.`,
              }
            }

            const entries = yield* Effect.promise(() => fsNode.readdir(workspace.inboxDir).catch(() => [] as string[]))
            const mdFiles = entries.filter((f) => f.toLowerCase().endsWith(".md") && f.toLowerCase() !== "readme.md")
            const pending: Array<{ filename: string; preview: string }> = []
            for (const f of mdFiles) {
              try {
                const raw = yield* fs.readFile(path.join(workspace.inboxDir, f))
                const txt = decoder.decode(raw).replace(/\s+/g, " ").trim()
                pending.push({ filename: f, preview: txt.slice(0, 220) })
              } catch {
                pending.push({ filename: f, preview: "(unreadable)" })
              }
            }

            return {
              output: { pending },
              content:
                pending.length === 0
                  ? "No pending inbox notes."
                  : `Pending inbox notes (${pending.length}):\n` +
                    pending.map((p) => `- ${p.filename}: ${p.preview}`).join("\n"),
            }
          }),
      })
    })
  }),
}
