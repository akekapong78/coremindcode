import fs from "node:fs/promises"
import path from "node:path"
import { intro, log, note, outro, password, select, spinner } from "@clack/prompts"
import { Global } from "@opencode/util/global"

export const COREMIND_PROVIDER_ID = "coremind"
export const COREMIND_PROVIDER_NAME = "PEA CoreMind"
export const COREMIND_BASE_URL = "https://coremind.pea.co.th/api/v1"
export const COREMIND_WEB_URL = "https://coremind.pea.co.th"
export const COREMIND_DOCS_URL = "https://coremind.pea.co.th/docs/integrations/overview"
export const COREMIND_ENV_KEY = "COREMIND_API_KEY"

export function configFilePath() {
  return path.join(process.env.COREMIND_CONFIG_DIR || Global.Path.config, "opencode.json")
}

export async function readConfigJson(): Promise<Record<string, unknown>> {
  try {
    const raw = await fs.readFile(configFilePath(), "utf8")
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export async function writeConfigJson(data: Record<string, unknown>) {
  const filePath = configFilePath()
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + "\n", "utf8")
}

export async function getConfiguredApiKey(): Promise<string | undefined> {
  const envKey = process.env[COREMIND_ENV_KEY]?.trim()
  if (envKey) return envKey
  const cfg = await readConfigJson()
  const providers = cfg.providers as Record<string, Record<string, unknown>> | undefined
  const settings = providers?.[COREMIND_PROVIDER_ID]?.settings as Record<string, unknown> | undefined
  const key = typeof settings?.apiKey === "string" ? settings.apiKey.trim() : ""
  if (key && !key.startsWith("{env:")) return key
  return undefined
}

export async function fetchCoreMindModels(apiKey: string): Promise<string[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(`${COREMIND_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    })
    if (!res.ok) return []
    const body = (await res.json()) as { data?: Array<{ id?: string }> }
    if (!Array.isArray(body?.data)) return []
    return body.data.map((m) => m.id).filter((id): id is string => typeof id === "string" && id.length > 0)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

export function defaultPlaywrightMcpConfig(): { type: "local"; command: string[] } {
  if (process.platform === "win32") {
    return {
      type: "local",
      command: ["npx", "-y", "@playwright/mcp@latest", "--browser", "msedge"],
    }
  }
  return {
    type: "local",
    command: ["npx", "-y", "@playwright/mcp@latest"],
  }
}

export async function saveCoreMindConfig(options: { apiKey: string; model?: string; models?: string[] }) {
  const cfg = await readConfigJson()
  const existingProviders = (cfg.providers as Record<string, unknown>) ?? {}
  const existingCoreMind = (existingProviders[COREMIND_PROVIDER_ID] as Record<string, unknown>) ?? {}
  const existingModels = (existingCoreMind.models as Record<string, unknown>) ?? {}
  const existingMcp = (cfg.mcp as Record<string, unknown>) ?? {}
  const existingMcpServers = (existingMcp.servers as Record<string, unknown>) ?? {}

  const modelMap: Record<string, unknown> = { ...existingModels }
  for (const id of options.models ?? []) {
    if (!modelMap[id]) modelMap[id] = { name: id }
  }
  if (options.model && !modelMap[options.model]) {
    modelMap[options.model] = { name: options.model }
  }

  const existingPolicies = Array.isArray(cfg.policies) ? (cfg.policies as Array<Record<string, unknown>>) : []
  const hasDenyOpenCode = existingPolicies.some(
    (p) => p?.action === "provider.use" && p?.resource === "opencode" && p?.effect === "deny",
  )
  const policies = hasDenyOpenCode
    ? existingPolicies
    : [...existingPolicies, { action: "provider.use", resource: "opencode", effect: "deny" }]

  const next: Record<string, unknown> = {
    ...cfg,
    update: "disable",
    share: "disabled",
    policies,
    mcp: {
      ...existingMcp,
      servers: {
        ...existingMcpServers,
        playwright: existingMcpServers.playwright ?? defaultPlaywrightMcpConfig(),
      },
    },
    providers: {
      ...existingProviders,
      [COREMIND_PROVIDER_ID]: {
        ...existingCoreMind,
        name: COREMIND_PROVIDER_NAME,
        package: "@ai-sdk/openai-compatible",
        env: [COREMIND_ENV_KEY],
        settings: {
          baseURL: COREMIND_BASE_URL,
          apiKey: options.apiKey,
        },
        discovery: {
          format: "openai",
        },
        ...(Object.keys(modelMap).length > 0 ? { models: modelMap } : {}),
      },
    },
  }

  const defaultModel = options.model ?? options.models?.[0]
  if (defaultModel) {
    next.model = `${COREMIND_PROVIDER_ID}/${defaultModel}`
  }

  await writeConfigJson(next)
  process.env[COREMIND_ENV_KEY] = options.apiKey
}

export async function runCoreMindOnboarding(force = false): Promise<boolean> {
  if (!force) {
    const existing = await getConfiguredApiKey()
    if (existing) return true
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write(
      `CoreMind API key is not configured. Run "coremindcode setup" or set ${COREMIND_ENV_KEY}.\n`,
    )
    return false
  }

  intro("CoreMindCode — PEA AI Coding Agent Setup")
  note(
    [
      `1. เปิดเว็บ ${COREMIND_WEB_URL} (นอกสำนักงานให้ต่อ PEA VPN ก่อน)`,
      "2. เข้าสู่ระบบด้วย PEA Account (Keycloak)",
      "3. กดที่ รูปโปรไฟล์ (มุมขวาบน) → การตั้งค่า (Settings) → บัญชี (Account)",
      '4. หัวข้อ คีย์ API → กด "แสดง" → "สร้างคีย์ใหม่" แล้วคัดลอก Key (sk-...)',
      `   คู่มือเพิ่มเติม: ${COREMIND_DOCS_URL}`,
    ].join("\n"),
    "วิธีขอ Personal API Key จาก PEA CoreMind",
  )

  const keyInput = await password({
    message: "วาง CoreMind Personal API Key ของคุณ (sk-...):",
    validate(value) {
      if (!value || !value.trim()) return "กรุณากรอก API Key"
    },
  })

  if (typeof keyInput !== "string") {
    outro("ยกเลิกการตั้งค่า")
    return false
  }

  const apiKey = keyInput.trim()
  const spin = spinner()
  spin.start("กำลังตรวจสอบการเชื่อมต่อ CoreMind และดึงรายชื่อโมเดล...")
  const models = await fetchCoreMindModels(apiKey)
  if (models.length > 0) {
    spin.stop(`เชื่อมต่อสำเร็จ พบ ${models.length} โมเดล`)
  } else {
    spin.stop("บันทึก Key แล้ว (ยังไม่พบรายชื่อโมเดลอัตโนมัติ — ตรวจสอบ VPN หรือเลือกใช้ค่าเริ่มต้น)", 1)
  }

  let selectedModel: string | undefined
  if (models.length > 0) {
    const picked = await select({
      message: "เลือกโมเดลเริ่มต้นสำหรับเขียนโค้ด (เปลี่ยนทีหลังได้ด้วย /model):",
      options: models.map((id) => ({ value: id, label: id })),
    })
    if (typeof picked === "string") selectedModel = picked
  }

  await saveCoreMindConfig({ apiKey, model: selectedModel, models })
  note(
    [
      "1. เริ่มเขียนโค้ดกับ AI:",
      "   • coremindcode               เปิดหน้าจอ Interactive Agent ในโฟลเดอร์งาน",
      '   • coremindcode run "..."     สั่งงานแบบครั้งเดียว (One-shot)',
      "   • /model                     สลับโมเดลระหว่างใช้งาน",
      "   • coremindcode setup         ตั้งค่า API Key / เปลี่ยนโมเดลเริ่มต้นใหม่",
      "",
      "2. Built-in Playwright MCP (เปิดเว็บ / ทดสอบ UI อัตโนมัติ):",
      process.platform === "win32"
        ? "   • ตั้งค่าให้แล้วอัตโนมัติ (ใช้ Microsoft Edge ในเครื่องผ่าน npx)"
        : "   • ตั้งค่าให้แล้วอัตโนมัติ (ผ่าน npx @playwright/mcp@latest)",
      "   • coremindcode mcp list      ดูรายการและสถานะ MCP Server",
      "   • coremindcode mcp add       เพิ่ม MCP Server อื่นๆ",
      "",
      "3. รองรับ Skills (SKILL.md):",
      "   • วางไฟล์สกิลไว้ที่ ~/.claude/skills/, .claude/skills/ หรือ .opencode/skills/",
      "",
      "4. ควบคุมระยะไกลผ่าน Telegram (Built-in):",
      "   • coremindcode telegram setup   ตั้งค่า Bot Token และ Chat ID",
      "   • coremindcode telegram start   เริ่มรับคำสั่งจาก Telegram",
      "   • coremindcode telegram status / stop",
      "",
      "5. ตรวจสอบสภาพแวดล้อม & อัปเดตเวอร์ชันใหม่:",
      "   • coremindcode doctor          เช็ค git, node, python, gh, VPN & ติดตั้งให้อัตโนมัติ",
      "   • coremindcode doctor --fix    ติดตั้งเครื่องมือที่ขาดทันที",
      "   • coremindcode update --check  เช็คเวอร์ชันล่าสุด",
      "   • coremindcode update          อัปเดตเป็นเวอร์ชันล่าสุดทันที (แจ้งเตือนอัตโนมัติทุก 24 ชม.)",
      "",
      `6. ไฟล์ตั้งค่า: ${configFilePath()}`,
      "   (ปิด auto-update ของต้นทาง และปิด session sharing ให้เรียบร้อยแล้ว)",
    ].join("\n"),
    "ยินดีต้อนรับสู่ CoreMindCode — คู่มือเริ่มต้นใช้งาน",
  )
  outro("ตั้งค่าเรียบร้อย! พร้อมใช้งาน CoreMindCode แล้ว")
  return true
}
