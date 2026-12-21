import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { confirm, intro, log, outro, spinner } from "@clack/prompts"
import { COREMIND_BASE_URL, getConfiguredApiKey } from "./config"

export interface CheckItem {
  name: string
  ok: boolean
  detail: string
  scoopPkg?: string
  brewPkg?: string
}

export function commandExists(cmd: string): { ok: boolean; version?: string } {
  try {
    const res = spawnSync(cmd, ["--version"], {
      encoding: "utf8",
      timeout: 4000,
      shell: process.platform === "win32",
    })
    if (res.status === 0) {
      const line = (res.stdout || res.stderr || "").trim().split(/\r?\n/)[0]?.trim()
      return { ok: true, version: line || "installed" }
    }
    return { ok: false }
  } catch {
    return { ok: false }
  }
}

export async function findWindowsEdge(): Promise<string | undefined> {
  if (process.platform !== "win32") return undefined
  const candidates = [
    path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
    path.join(process.env["ProgramFiles"] || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
    path.join(process.env["LOCALAPPDATA"] || "", "Microsoft\\Edge\\Application\\msedge.exe"),
  ]
  for (const p of candidates) {
    if (!p) continue
    try {
      await fs.access(p)
      return p
    } catch {
      // continue
    }
  }
  return undefined
}

export async function checkEndpoint(url: string, headers?: Record<string, string>): Promise<{ ok: boolean; detail: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(url, { headers, signal: controller.signal })
    return { ok: true, detail: `HTTP ${res.status}` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: msg }
  } finally {
    clearTimeout(timer)
  }
}

export async function collectDoctorChecks(): Promise<CheckItem[]> {
  const checks: CheckItem[] = []

  const tools: Array<{ name: string; cmd: string; scoopPkg: string; brewPkg: string }> = [
    { name: "git", cmd: "git", scoopPkg: "git", brewPkg: "git" },
    { name: "node", cmd: "node", scoopPkg: "nodejs-lts", brewPkg: "node" },
    { name: "npx", cmd: "npx", scoopPkg: "nodejs-lts", brewPkg: "node" },
    { name: "python", cmd: "python", scoopPkg: "python", brewPkg: "python" },
    { name: "gh", cmd: "gh", scoopPkg: "gh", brewPkg: "gh" },
  ]

  for (const t of tools) {
    let res = commandExists(t.cmd)
    if (!res.ok && t.cmd === "python") {
      res = commandExists("python3")
    }
    checks.push({
      name: t.name,
      ok: res.ok,
      detail: res.ok ? (res.version ?? "installed") : "not found",
      scoopPkg: t.scoopPkg,
      brewPkg: t.brewPkg,
    })
  }

  if (process.platform === "win32") {
    const edge = await findWindowsEdge()
    checks.push({
      name: "msedge",
      ok: Boolean(edge),
      detail: edge ?? "not found (Playwright MCP will need Edge or Chromium)",
    })
  }

  const apiKey = await getConfiguredApiKey()
  checks.push({
    name: "coremind-api-key",
    ok: Boolean(apiKey),
    detail: apiKey ? "configured" : 'not set (run "coremindcode setup")',
  })

  const coremindNet = await checkEndpoint(
    `${COREMIND_BASE_URL}/models`,
    apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
  )
  checks.push({
    name: "coremind.pea.co.th",
    ok: coremindNet.ok,
    detail: coremindNet.ok
      ? `reachable (${coremindNet.detail})`
      : `unreachable (${coremindNet.detail}) — check PEA VPN / HTTPS_PROXY / NODE_EXTRA_CA_CERTS`,
  })

  const githubNet = await checkEndpoint("https://api.github.com/repos/akekapong78/coremindcode/releases/latest", {
    "User-Agent": "coremindcode",
  })
  checks.push({
    name: "github.com (updates)",
    ok: githubNet.ok,
    detail: githubNet.ok
      ? `reachable (${githubNet.detail})`
      : `unreachable (${githubNet.detail}) — check HTTPS_PROXY / NODE_EXTRA_CA_CERTS`,
  })

  return checks
}

export function buildInstallCommand(missingPackages: string[]): { label: string; command: string; args: string[] } | undefined {
  const unique = [...new Set(missingPackages)]
  if (unique.length === 0) return undefined

  if (process.platform === "win32") {
    // Works for both domain (non-admin) and personal (admin) machines:
    // If elevated, pass -RunAsAdmin to scoop installer; otherwise install in user-space cleanly.
    const pkgs = unique.join(" ")
    const ps = [
      "Set-ExecutionPolicy RemoteSigned -Scope CurrentUser -Force;",
      "if (!(Get-Command scoop -ErrorAction SilentlyContinue)) {",
      '  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);',
      '  irm get.scoop.sh -OutFile "$env:TEMP\\scoop.ps1";',
      '  if ($isAdmin) { & "$env:TEMP\\scoop.ps1" -RunAsAdmin } else { & "$env:TEMP\\scoop.ps1" }',
      "};",
      `scoop install ${pkgs}`,
    ].join(" ")
    return {
      label: `PowerShell (Scoop): scoop install ${pkgs}`,
      command: "powershell",
      args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
    }
  }

  if (process.platform === "darwin") {
    const pkgs = unique.join(" ")
    const sh = [
      'if ! command -v brew >/dev/null 2>&1; then',
      '  NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)";',
      '  eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv 2>/dev/null)";',
      "fi;",
      `brew install ${pkgs}`,
    ].join(" ")
    return {
      label: `macOS (Homebrew): brew install ${pkgs}`,
      command: "/bin/bash",
      args: ["-c", sh],
    }
  }

  return undefined
}

export async function runCoreMindDoctor(options?: { fix?: boolean }): Promise<void> {
  intro("CoreMindCode Doctor — Environment & Connectivity Check")
  const spin = spinner()
  spin.start("กำลังตรวจสอบเครื่องมือและการเชื่อมต่อ...")
  const checks = await collectDoctorChecks()
  spin.stop("ตรวจสอบเสร็จสิ้น")

  for (const item of checks) {
    if (item.ok) {
      log.success(`${item.name}: ${item.detail}`)
    } else {
      log.warn(`${item.name}: ${item.detail}`)
    }
  }

  const missingTools = checks.filter((c) => !c.ok && (c.scoopPkg || c.brewPkg))
  if (missingTools.length === 0) {
    outro("สภาพแวดล้อมพร้อมใช้งานครบถ้วนครับ!")
    return
  }

  const pkgNames = missingTools
    .map((t) => (process.platform === "win32" ? t.scoopPkg : t.brewPkg))
    .filter((p): p is string => Boolean(p))

  const installer = buildInstallCommand(pkgNames)
  if (!installer) {
    log.info(`กรุณาติดตั้งแพ็กเกจที่ขาดด้วย package manager ของระบบ: ${[...new Set(pkgNames)].join(", ")}`)
    outro("พบเครื่องมือที่ยังไม่ครบ กรุณาติดตั้งเพิ่มเติม")
    return
  }

  let shouldInstall = options?.fix ?? false
  if (!shouldInstall && process.stdin.isTTY && process.stdout.isTTY) {
    const answer = await confirm({
      message: `พบเครื่องมือที่ขาด (${[...new Set(pkgNames)].join(", ")}) ต้องการติดตั้งอัตโนมัติเลยไหม?`,
      initialValue: true,
    })
    shouldInstall = answer === true
  }

  if (!shouldInstall) {
    log.info(`สามารถรันติดตั้งภายหลังได้ด้วย: coremindcode doctor --fix`)
    outro("เสร็จสิ้นการตรวจสอบ")
    return
  }

  log.step(`กำลังติดตั้ง: ${installer.label}`)
  const res = spawnSync(installer.command, installer.args, { stdio: "inherit" })
  if (res.status === 0) {
    outro("ติดตั้งเครื่องมือเรียบร้อย! แนะนำให้เปิด Terminal ใหม่เพื่อให้ PATH อัปเดต")
  } else {
    log.error(`การติดตั้งไม่สำเร็จ (exit code ${res.status ?? "unknown"})`)
    outro("กรุณาตรวจสอบ Proxy / การเชื่อมต่อ แล้วลองใหม่อีกครั้ง")
    process.exitCode = 1
  }
}
