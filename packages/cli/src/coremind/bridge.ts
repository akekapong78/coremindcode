import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { COREMIND_PROVIDER_ID, readConfigJson } from "./config"

export function normalizeBridgeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!URL.canParse(trimmed)) {
    throw new Error(`Invalid bridge URL: ${rawUrl}`)
  }
  const parsed = new URL(trimmed)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Bridge URL must use http:// or https://: ${rawUrl}`)
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "")
  const finalPath = cleanPath.endsWith("/api/v1") ? cleanPath : `${cleanPath}/api/v1`
  return `${parsed.origin}${finalPath}`
}

export async function createBridgeConfig(rawUrl: string): Promise<{
  dir: string
  baseURL: string
  cleanup: () => Promise<void>
}> {
  const baseURL = normalizeBridgeBaseUrl(rawUrl)
  const cfg = await readConfigJson()
  const providers = (cfg.providers as Record<string, Record<string, unknown>>) ?? {}
  const coremind = (providers[COREMIND_PROVIDER_ID] as Record<string, unknown>) ?? {}
  const settings = (coremind.settings as Record<string, unknown>) ?? {}

  const next: Record<string, unknown> = {
    ...cfg,
    providers: {
      ...providers,
      [COREMIND_PROVIDER_ID]: {
        ...coremind,
        settings: {
          ...settings,
          baseURL,
        },
      },
    },
  }

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "coremindcode-bridge-"))
  await fs.writeFile(path.join(dir, "opencode.json"), JSON.stringify(next, null, 2) + "\n", "utf8")

  return {
    dir,
    baseURL,
    cleanup: async () => {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    },
  }
}

export async function runCoreMindBridge(rawUrl: string): Promise<void> {
  const { dir, baseURL, cleanup } = await createBridgeConfig(rawUrl)
  process.stdout.write(`[CoreMindCode Bridge] Starting temporary session via ${baseURL}\n`)
  process.stdout.write("[CoreMindCode Bridge] Default config will remain unchanged after exit.\n")

  try {
    const base = path.basename(process.execPath).toLowerCase()
    const isScriptRuntime = base.startsWith("bun") || base.startsWith("node")
    const entryArgs = isScriptRuntime && process.argv[1] ? [process.argv[1], "--standalone"] : ["--standalone"]

    const res = spawnSync(process.execPath, entryArgs, {
      stdio: "inherit",
      env: {
        ...process.env,
        COREMIND_CONFIG_DIR: dir,
        OPENCODE_CONFIG_DIR: dir,
      },
    })
    if (typeof res.status === "number" && res.status !== 0) {
      process.exitCode = res.status
    }
  } finally {
    await cleanup()
  }
}
