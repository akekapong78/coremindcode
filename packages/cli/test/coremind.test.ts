import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Commands } from "../src/commands/commands"
import {
  COREMIND_BASE_URL,
  COREMIND_PROVIDER_ID,
  configFilePath,
  defaultPlaywrightMcpConfig,
  getConfiguredApiKey,
  readConfigJson,
  saveCoreMindConfig,
  writeConfigJson,
} from "../src/coremind/config"
import {
  checkForCoreMindUpdate,
  compareVersions,
  getAssetName,
  updateCachePath,
} from "../src/coremind/update"
import { buildInstallCommand } from "../src/coremind/doctor"
import { createBridgeConfig, normalizeBridgeBaseUrl } from "../src/coremind/bridge"

describe("CoreMindCode CLI", () => {
  test("registers coremindcode with setup and telegram commands and without bloat", () => {
    expect(Commands.name).toBe("coremindcode")
    expect(Commands.commands.setup).toBeDefined()
    expect(Commands.commands.update).toBeDefined()
    expect(Commands.commands.doctor).toBeDefined()
    expect(Commands.commands.bridge).toBeDefined()
    expect(Commands.commands.uninstall).toBeDefined()
    expect(Commands.commands.telegram).toBeDefined()
    expect(Commands.commands.telegram.commands.setup).toBeDefined()
    expect(Commands.commands.telegram.commands.start).toBeDefined()
    expect(Commands.commands.telegram.commands.status).toBeDefined()
    expect(Commands.commands.telegram.commands.stop).toBeDefined()
    expect(Commands.commands.run).toBeDefined()
    expect(Commands.commands.mcp).toBeDefined()
    expect(Commands.commands.serve).toBeDefined()

    const names = Object.keys(Commands.commands)
    expect(names).not.toContain("upgrade")
    expect(names).not.toContain("acp")
    expect(names).not.toContain("machine")
    expect(names).not.toContain("pair")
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
    expect(cfg.policies).toEqual([{ action: "provider.use", resource: "opencode", effect: "deny" }])

    const providers = cfg.providers as Record<string, Record<string, unknown>>
    expect(providers[COREMIND_PROVIDER_ID].package).toBe("@ai-sdk/openai-compatible")
    expect((providers[COREMIND_PROVIDER_ID].settings as Record<string, unknown>).baseURL).toBe(COREMIND_BASE_URL)
    expect((providers[COREMIND_PROVIDER_ID].discovery as Record<string, unknown>).format).toBe("openai")
    expect(await getConfiguredApiKey()).toBe("sk-test-123")
    expect(configFilePath().startsWith(tmpDir)).toBe(true)

    const mcp = cfg.mcp as { servers?: Record<string, unknown> }
    expect(mcp.servers?.playwright).toEqual(defaultPlaywrightMcpConfig())
  })

  test("preserves custom playwright and other MCP servers when saving CoreMind config", async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coremindcode-test-"))
    process.env.COREMIND_CONFIG_DIR = tmpDir
    delete process.env.COREMIND_API_KEY

    const customPlaywright = { type: "local", command: ["npx", "@playwright/mcp@latest", "--headless"] }
    await writeConfigJson({
      mcp: {
        servers: {
          playwright: customPlaywright,
          custom: { type: "remote", url: "https://example.com/mcp" },
        },
      },
    })

    await saveCoreMindConfig({ apiKey: "sk-test-456" })

    const cfg = await readConfigJson()
    const mcp = cfg.mcp as { servers?: Record<string, unknown> }
    expect(mcp.servers?.playwright).toEqual(customPlaywright)
    expect(mcp.servers?.custom).toEqual({ type: "remote", url: "https://example.com/mcp" })
  })
})

describe("CoreMind update checker", () => {
  const prevConfigDir = process.env.COREMIND_CONFIG_DIR
  let tmpDir: string | undefined

  afterEach(async () => {
    if (prevConfigDir === undefined) delete process.env.COREMIND_CONFIG_DIR
    else process.env.COREMIND_CONFIG_DIR = prevConfigDir
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true })
      tmpDir = undefined
    }
  })

  test("compares semver and preview versions accurately", () => {
    expect(compareVersions("0.1.0", "0.2.0")).toBe(-1)
    expect(compareVersions("v0.2.0", "0.2.0")).toBe(0)
    expect(compareVersions("0.2.1", "0.2.0")).toBe(1)
    expect(compareVersions("0.0.0-detached-12", "0.1.1")).toBe(-1)
  })

  test("resolves release asset names by platform and arch", () => {
    expect(getAssetName("win32", "x64")).toBe("coremindcode-windows-x64.exe")
    expect(getAssetName("darwin", "arm64")).toBe("coremindcode-darwin-arm64")
    expect(getAssetName("linux", "x64")).toBe("coremindcode-linux-x64")
    expect(getAssetName("linux", "arm")).toBeUndefined()
  })

  test("checks GitHub releases and caches result for 24h", async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coremindcode-update-"))
    process.env.COREMIND_CONFIG_DIR = tmpDir

    let fetchCount = 0
    const mockFetch = (async () => {
      fetchCount += 1
      return Response.json({
        tag_name: "v0.2.0",
        html_url: "https://github.com/akekapong78/coremindcode/releases/tag/v0.2.0",
        assets: [
          {
            name: "coremindcode-windows-x64.exe",
            browser_download_url: "https://example.com/coremindcode-windows-x64.exe",
          },
        ],
      })
    }) as unknown as typeof fetch

    const first = await checkForCoreMindUpdate({ currentVersion: "0.1.0", fetchFn: mockFetch })
    expect(first?.updateAvailable).toBe(true)
    expect(first?.latest.version).toBe("0.2.0")
    expect(fetchCount).toBe(1)
    expect(updateCachePath().startsWith(tmpDir)).toBe(true)

    const second = await checkForCoreMindUpdate({ currentVersion: "0.1.0", fetchFn: mockFetch })
    expect(second?.updateAvailable).toBe(true)
    expect(fetchCount).toBe(1)
  })

  test("builds install command deduplicating packages", () => {
    const cmd = buildInstallCommand(["git", "nodejs-lts", "nodejs-lts", "python", "gh"])
    expect(cmd).toBeDefined()
    expect(cmd?.label).toContain("git nodejs-lts python gh")
  })

  test("normalizes bridge URL and creates isolated temporary config without mutating default", async () => {
    expect(normalizeBridgeBaseUrl("https://abc-123.trycloudflare.com")).toBe(
      "https://abc-123.trycloudflare.com/api/v1",
    )
    expect(normalizeBridgeBaseUrl("https://abc-123.trycloudflare.com/api/v1/")).toBe(
      "https://abc-123.trycloudflare.com/api/v1",
    )

    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "coremindcode-bridge-test-"))
    process.env.COREMIND_CONFIG_DIR = tmpDir
    await saveCoreMindConfig({ apiKey: "sk-bridge-999", model: "qwen3-coder" })

    const bridge = await createBridgeConfig("https://temp-tunnel.trycloudflare.com")
    try {
      const tempCfg = JSON.parse(await fs.readFile(path.join(bridge.dir, "opencode.json"), "utf8")) as {
        providers: { coremind: { settings: { baseURL: string; apiKey: string } } }
      }
      expect(tempCfg.providers.coremind.settings.baseURL).toBe("https://temp-tunnel.trycloudflare.com/api/v1")
      expect(tempCfg.providers.coremind.settings.apiKey).toBe("sk-bridge-999")

      // Default config must remain unchanged
      const origCfg = await readConfigJson()
      const origUrl = (origCfg.providers as Record<string, { settings: { baseURL: string } }>).coremind.settings.baseURL
      expect(origUrl).toBe(COREMIND_BASE_URL)
    } finally {
      await bridge.cleanup()
    }
  })
})
