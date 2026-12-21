import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Commands } from "../src/commands/commands"
import {
  COREMIND_BASE_URL,
  COREMIND_PROVIDER_ID,
  configFilePath,
  getConfiguredApiKey,
  readConfigJson,
  saveCoreMindConfig,
} from "../src/coremind/config"

describe("CoreMindCode CLI", () => {
  test("registers coremindcode with setup and telegram commands and without bloat", () => {
    expect(Commands.name).toBe("coremindcode")
    expect(Commands.commands.setup).toBeDefined()
    expect(Commands.commands.telegram).toBeDefined()
    expect(Commands.commands.telegram.commands.setup).toBeDefined()
    expect(Commands.commands.telegram.commands.start).toBeDefined()
    expect(Commands.commands.telegram.commands.status).toBeDefined()
    expect(Commands.commands.telegram.commands.stop).toBeDefined()
    expect(Commands.commands.run).toBeDefined()
    expect(Commands.commands.mcp).toBeDefined()

    const names = Object.keys(Commands.commands)
    expect(names).not.toContain("upgrade")
    expect(names).not.toContain("acp")
    expect(names).not.toContain("machine")
    expect(names).not.toContain("pair")
    expect(names).not.toContain("serve")
  })
})

describe("CoreMind config", () => {
  const prevConfigDir = process.env.COREMIND_CONFIG_DIR
  const prevKey = process.env.COREMIND_API_KEY
  let tmpDir: string | undefined

  afterEach(async () => {
    if (prevConfigDir === undefined) delete process.env.COREMIND_CONFIG_DIR
    else process.env.COREMIND_CONFIG_DIR = prevConfigDir
    if (prevKey === undefined) delete process.env.COREMIND_API_KEY
    else process.env.COREMIND_API_KEY = prevKey
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true })
      tmpDir = undefined
    }
  })

  test("saves CoreMind provider with disabled share and update", async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coremindcode-test-"))
    process.env.COREMIND_CONFIG_DIR = tmpDir
    delete process.env.COREMIND_API_KEY

    await saveCoreMindConfig({
      apiKey: "sk-test-123",
      model: "qwen3-coder",
      models: ["qwen3-coder", "gpt-4o"],
    })

    const cfg = await readConfigJson()
    expect(cfg.update).toBe("disable")
    expect(cfg.share).toBe("disabled")
    expect(cfg.model).toBe(`${COREMIND_PROVIDER_ID}/qwen3-coder`)

    const providers = cfg.providers as Record<string, Record<string, unknown>>
    expect(providers[COREMIND_PROVIDER_ID].package).toBe("@ai-sdk/openai-compatible")
    expect((providers[COREMIND_PROVIDER_ID].settings as Record<string, unknown>).baseURL).toBe(COREMIND_BASE_URL)
    expect((providers[COREMIND_PROVIDER_ID].discovery as Record<string, unknown>).format).toBe("openai")
    expect(await getConfiguredApiKey()).toBe("sk-test-123")
    expect(configFilePath().startsWith(tmpDir)).toBe(true)
  })
})
