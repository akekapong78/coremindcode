import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { OpenCodeClient } from "@opencode/client"
import { ensureEnvSecretsEnabled, listEnvSecrets, validateEnvName } from "../src/coremind/env"

describe("coremind env", () => {
  test("validates env variable names and rejects reserved names", () => {
    expect(validateEnvName("MY_API_KEY")).toBeUndefined()
    expect(validateEnvName("_PRIVATE_1")).toBeUndefined()
    expect(validateEnvName("")).toBeDefined()
    expect(validateEnvName("123_BAD")).toBeDefined()
    expect(validateEnvName("BAD-NAME")).toBeDefined()
    expect(validateEnvName("PATH")).toBeDefined()
    expect(validateEnvName("opencode_flags")).toBeDefined()
  })

  test("enables experimental.env_secrets in config and server", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "coremind-env-test-"))
    const prev = process.env.COREMIND_CONFIG_DIR
    process.env.COREMIND_CONFIG_DIR = dir
    let updatedPayload: unknown
    const mockClient = {
      experimental: {
        config: {
          update: async (payload: unknown) => {
            updatedPayload = payload
            return {}
          },
        },
        secret: {
          list: async () => [{ id: "1", name: "LINE_TOKEN", scope: "global", timeCreated: 0, timeUpdated: 0 }],
        },
      },
      project: {
        list: async () => [],
      },
    } as unknown as OpenCodeClient

    try {
      await ensureEnvSecretsEnabled(mockClient)
      const saved = JSON.parse(await fs.readFile(path.join(dir, "opencode.json"), "utf8"))
      expect(saved.experimental?.env_secrets).toBe(true)
      expect(updatedPayload).toEqual({ experimental: { env_secrets: true } })

      const chunks: string[] = []
      const origWrite = process.stdout.write.bind(process.stdout)
      process.stdout.write = ((chunk: string | Uint8Array) => {
        chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"))
        return true
      }) as typeof process.stdout.write
      try {
        await listEnvSecrets(mockClient)
      } finally {
        process.stdout.write = origWrite
      }
      expect(chunks.join("")).toContain("LINE_TOKEN")
      expect(chunks.join("")).toContain("(global)")
    } finally {
      if (prev === undefined) delete process.env.COREMIND_CONFIG_DIR
      else process.env.COREMIND_CONFIG_DIR = prev
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
