export * as WikiTools from "./wiki.js"

import { ToolFailure } from "@opencode/ai/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { FSUtil } from "@opencode/util/fs-util"
import { Effect, Option, Schema } from "effect"
import path from "path"
import { Wiki } from "../../wiki.js"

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
    description: "Relative path or name of the wiki page to read (e.g. 'policies/reference-links-policy.md' or 'projects/stock-trading-cash.md').",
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
    description: "Details, decisions, user preferences, or codebase discovery to preserve.",
  }),
  tags: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Optional categorization tags (e.g. ['policy', 'ghg']).",
  }),
})

const CaptureOutput = Schema.Struct({
  savedTo: Schema.String,
  summary: Schema.String,
})

export const Plugin = {
  id: "opencode.tool.wiki",
  effect: Effect.fn("WikiTools.Plugin")(function* (ctx: Context) {
    const wiki = yield* Wiki.Service
    const fs = yield* FSUtil.Service

    yield* ctx.tool.transform((editor) => {
      // 1. wiki_query tool
      editor.add({
        name: "wiki_query",
        description: "Search topics, policies, entities, and project facts in the shared LLM Wiki memory.",
        input: QueryInput,
        output: QueryOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.findWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace found." })
            }
            const workspace = workspaceOpt.value
            const q = input.query.toLowerCase()
            const matches: Array<{ file: string; title: string; preview: string }> = []

            const files = yield* fs.glob(workspace.root, "**/*.md")
            for (const file of files) {
              try {
                const raw = yield* fs.readFile(file)
                const text = new TextDecoder().decode(raw)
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

      // 2. wiki_read tool
      editor.add({
        name: "wiki_read",
        description: "Read an authoritative page or policy document directly from the LLM Wiki.",
        input: ReadInput,
        output: ReadOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.findWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace found." })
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
            const content = new TextDecoder().decode(raw)
            const displayPath = path.relative(workspace.root, target).replace(/\\/g, "/")

            return {
              output: { path: displayPath, content },
              content: `# Wiki Page: ${displayPath}\n\n${content}`,
            }
          }),
      })

      // 3. wiki_capture tool
      editor.add({
        name: "wiki_capture",
        description:
          "Capture new rules, user preferences, codebase discoveries, or decisions into the LLM Wiki inbox for permanent memory retention.",
        input: CaptureInput,
        output: CaptureOutput,
        options: { codemode: true },
        execute: (input) =>
          Effect.gen(function* () {
            const workspaceOpt = yield* wiki.findWorkspace()
            if (Option.isNone(workspaceOpt)) {
              return yield* new ToolFailure({ message: "No LLM Wiki workspace found to store memory." })
            }
            const workspace = workspaceOpt.value
            yield* fs.ensureDir(workspace.inboxDir)

            const date = new Date().toISOString().slice(0, 10)
            const cleanTitle = input.title
              .toLowerCase()
              .replace(/[^a-z0-9_-]/g, "-")
              .replace(/-+/g, "-")
            const filename = `${date}-coremind-${cleanTitle}.md`
            const fullPath = path.join(workspace.inboxDir, filename)

            const tagHeaders = input.tags && input.tags.length > 0 ? `\nTags: ${input.tags.join(", ")}` : ""
            const noteContent = `# ${input.title}\n\nDate: ${date}\nCaptured-By: CoreMindCode Agent${tagHeaders}\n\n${input.content.trim()}\n`

            yield* fs.writeFile(fullPath, new TextEncoder().encode(noteContent))

            return {
              output: { savedTo: fullPath, summary: `Captured note: ${input.title}` },
              content: `Successfully captured memory note to inbox: \`${filename}\`\nThis will be indexed and compiled into authoritative LLM Wiki.`,
            }
          }),
      })
    })
  }),
}
