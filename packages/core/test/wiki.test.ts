import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Wiki, bootstrapWikiAt, detectSecret } from "../src/wiki.js"

describe("Wiki service", () => {
  test("defines Service tag correctly", () => {
    expect(Wiki.Service).toBeDefined()
  })

  test("bootstrapWikiAt creates full zero-config wiki structure and preserves existing index.md", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "coremind-wiki-test-"))
    try {
      const fsOps = {
        ensureDir: async (dir: string) => {
          await fs.mkdir(dir, { recursive: true })
        },
        exists: async (p: string) =>
          fs.access(p).then(
            () => true,
            () => false,
          ),
        writeText: async (p: string, text: string) => {
          await fs.writeFile(p, text, "utf8")
        },
      }

      const ws = await bootstrapWikiAt(tmp, fsOps)
      expect(ws.bootstrapped).toBe(true)
      expect(await fsOps.exists(ws.indexFile)).toBe(true)
      expect(await fsOps.exists(ws.schemaFile!)).toBe(true)
      expect(await fsOps.exists(ws.logFile)).toBe(true)
      expect(await fsOps.exists(ws.inboxDir)).toBe(true)
      expect(await fsOps.exists(ws.archiveDir)).toBe(true)

      // Calling bootstrap again must NOT overwrite custom index.md
      await fs.writeFile(ws.indexFile, "# Custom Existing Index\n", "utf8")
      await bootstrapWikiAt(tmp, fsOps)
      const after = await fs.readFile(ws.indexFile, "utf8")
      expect(after).toBe("# Custom Existing Index\n")
    } finally {
      await fs.rm(tmp, { recursive: true, force: true })
    }
  })

  test("detectSecret blocks leaked credentials and allows normal notes", () => {
    expect(detectSecret("ghp_1234567890abcdefghijklmnop")).toBe("GitHub PAT")
    expect(detectSecret("sk-abcdef1234567890abcdef123456")).toBe("API Key (sk-)")
    expect(detectSecret("123456789:AAHXxEXOVqx6OYzQnBjQv2nCTCeSeMlPDDI")).toBe("Telegram Bot Token")
    expect(detectSecret("-----BEGIN RSA PRIVATE KEY-----")).toBe("Private Key")
    expect(detectSecret("Use pnpm build before pushing frontend PRs.")).toBeUndefined()
  })
})
