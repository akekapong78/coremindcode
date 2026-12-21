import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "@opencode/util/global"
import { OPENCODE_VERSION } from "../version"

export const COREMIND_GITHUB_REPO = "akekapong78/coremindcode"
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

export interface ReleaseInfo {
  tagName: string
  version: string
  htmlUrl: string
  assets: Array<{ name: string; browser_download_url: string }>
}

export interface UpdateCheckResult {
  current: string
  latest: ReleaseInfo
  updateAvailable: boolean
}

interface UpdateCache {
  checkedAt: number
  latest?: ReleaseInfo
}

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "")
}

function parseSemver(version: string): [number, number, number] | undefined {
  const clean = normalizeVersion(version).split("-")[0]
  const parts = clean.split(".")
  if (parts.length !== 3) return undefined
  const nums = parts.map((p) => Number(p))
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return undefined
  return [nums[0], nums[1], nums[2]]
}

/**
 * Returns -1 if current < latest, 0 if equal, 1 if current > latest.
 * Untracked preview builds (0.0.0-*) are treated as older than any >0.0.0 release.
 */
export function compareVersions(current: string, latest: string): number {
  const curNorm = normalizeVersion(current)
  const latNorm = normalizeVersion(latest)
  if (curNorm === latNorm) return 0

  const cur = parseSemver(curNorm)
  const lat = parseSemver(latNorm)
  if (!cur || !lat) return 0

  // 0.0.0-* preview/untagged builds are older than any tagged release > 0.0.0
  if (cur[0] === 0 && cur[1] === 0 && cur[2] === 0 && (lat[0] > 0 || lat[1] > 0 || lat[2] > 0)) {
    return -1
  }

  for (let i = 0; i < 3; i++) {
    if (cur[i] < lat[i]) return -1
    if (cur[i] > lat[i]) return 1
  }
  return 0
}

export function getAssetName(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string | undefined {
  if (platform === "win32" && arch === "x64") return "coremindcode-windows-x64.exe"
  if (platform === "darwin" && arch === "arm64") return "coremindcode-darwin-arm64"
  if (platform === "linux" && arch === "x64") return "coremindcode-linux-x64"
  return undefined
}

export function updateCachePath(): string {
  return path.join(process.env.COREMIND_CONFIG_DIR || Global.Path.config, "update-check.json")
}

async function readUpdateCache(): Promise<UpdateCache | undefined> {
  try {
    const raw = await fs.readFile(updateCachePath(), "utf8")
    const parsed = JSON.parse(raw) as UpdateCache
    return typeof parsed?.checkedAt === "number" ? parsed : undefined
  } catch {
    return undefined
  }
}

async function writeUpdateCache(cache: UpdateCache): Promise<void> {
  try {
    const filePath = updateCachePath()
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, JSON.stringify(cache, null, 2) + "\n", "utf8")
  } catch {
    // Ignore cache write errors
  }
}

export async function fetchLatestRelease(
  repo = COREMIND_GITHUB_REPO,
  timeoutMs = 5000,
  fetchFn: typeof fetch = fetch,
): Promise<ReleaseInfo | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "coremindcode",
      },
      signal: controller.signal,
    })
    if (!res.ok) return undefined
    const body = (await res.json()) as {
      tag_name?: string
      html_url?: string
      assets?: Array<{ name?: string; browser_download_url?: string }>
    }
    if (!body?.tag_name) return undefined
    const assets = Array.isArray(body.assets)
      ? body.assets
          .filter((a): a is { name: string; browser_download_url: string } =>
            typeof a?.name === "string" && typeof a?.browser_download_url === "string",
          )
      : []
    return {
      tagName: body.tag_name,
      version: normalizeVersion(body.tag_name),
      htmlUrl: body.html_url ?? `https://github.com/${repo}/releases/latest`,
      assets,
    }
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

export async function checkForCoreMindUpdate(options?: {
  force?: boolean
  currentVersion?: string
  repo?: string
  fetchFn?: typeof fetch
}): Promise<UpdateCheckResult | undefined> {
  const current = options?.currentVersion ?? OPENCODE_VERSION
  const force = options?.force ?? false

  if (!force) {
    const cached = await readUpdateCache()
    if (cached && Date.now() - cached.checkedAt < UPDATE_CHECK_INTERVAL_MS && cached.latest) {
      return {
        current,
        latest: cached.latest,
        updateAvailable: current !== "local" && compareVersions(current, cached.latest.version) < 0,
      }
    }
  }

  const latest = await fetchLatestRelease(options?.repo, force ? 10_000 : 3500, options?.fetchFn)
  if (!latest) return undefined

  await writeUpdateCache({ checkedAt: Date.now(), latest })
  return {
    current,
    latest,
    updateAvailable: current !== "local" && compareVersions(current, latest.version) < 0,
  }
}

export async function cleanupOldBinary(execPath = process.execPath): Promise<void> {
  try {
    await fs.rm(`${execPath}.old`, { force: true })
  } catch {
    // Ignore if still locked or missing
  }
}

export async function notifyIfCoreMindUpdateAvailable(): Promise<void> {
  await cleanupOldBinary()
  if (!process.stderr.isTTY) return
  const result = await checkForCoreMindUpdate()
  if (!result?.updateAvailable) return
  process.stderr.write(
    `[CoreMindCode] มีเวอร์ชันใหม่ v${result.latest.version} (ปัจจุบัน: ${result.current}) — รัน "coremindcode update" เพื่ออัปเดต\n`,
  )
}

function resolveTargetBinaryPath(): string | undefined {
  const base = path.basename(process.execPath).toLowerCase()
  if (base === "coremindcode" || base === "coremindcode.exe") {
    return process.execPath
  }
  return undefined
}

export async function runCoreMindUpdate(options?: { checkOnly?: boolean }): Promise<void> {
  process.stdout.write(`Current version: ${OPENCODE_VERSION}\n`)
  process.stdout.write("Checking GitHub Releases for updates...\n")

  const result = await checkForCoreMindUpdate({ force: true })
  if (!result) {
    process.stderr.write("Unable to check for updates. Verify your internet/proxy connection and try again.\n")
    process.exitCode = 1
    return
  }

  if (!result.updateAvailable && OPENCODE_VERSION !== "local") {
    process.stdout.write(`CoreMindCode is already up to date (v${result.latest.version}).\n`)
    return
  }

  process.stdout.write(`New version available: v${result.latest.version} (${result.latest.htmlUrl})\n`)
  if (options?.checkOnly) {
    process.stdout.write('Run "coremindcode update" to install the update.\n')
    return
  }

  const assetName = getAssetName()
  if (!assetName) {
    process.stderr.write(`Unsupported platform/architecture for binary self-update: ${process.platform}/${process.arch}\n`)
    process.exitCode = 1
    return
  }

  const targetPath = resolveTargetBinaryPath()
  if (!targetPath) {
    process.stderr.write(
      `Self-update is only supported on installed coremindcode binaries (currently running via ${path.basename(process.execPath)}).\n`,
    )
    process.exitCode = 1
    return
  }

  const asset = result.latest.assets.find((a) => a.name === assetName)
  const downloadUrl =
    asset?.browser_download_url ?? `https://github.com/${COREMIND_GITHUB_REPO}/releases/latest/download/${assetName}`

  process.stdout.write(`Downloading ${assetName}...\n`)
  const res = await fetch(downloadUrl, {
    headers: { "User-Agent": "coremindcode" },
  })
  if (!res.ok) {
    process.stderr.write(`Download failed (${res.status} ${res.statusText}): ${downloadUrl}\n`)
    process.exitCode = 1
    return
  }

  const bytes = new Uint8Array(await res.arrayBuffer())
  const tmpPath = `${targetPath}.new`
  await fs.writeFile(tmpPath, bytes)

  if (process.platform === "win32") {
    const backupPath = `${targetPath}.old`
    await fs.rm(backupPath, { force: true }).catch(() => {})
    await fs.rename(targetPath, backupPath)
    await fs.rename(tmpPath, targetPath)
    await fs.rm(backupPath, { force: true }).catch(() => {})
  } else {
    await fs.chmod(tmpPath, 0o755)
    await fs.rename(tmpPath, targetPath)
  }

  process.stdout.write(`Updated CoreMindCode to v${result.latest.version}!\n`)
}
