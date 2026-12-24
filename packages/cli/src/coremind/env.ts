import path from "node:path"
import { confirm, intro, isCancel, log, note, outro, password, select, text } from "@clack/prompts"
import type { OpenCodeClient } from "@opencode/client"
import { readConfigJson, writeConfigJson } from "./config"

const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESERVED_NAMES = new Set([
  "PATH",
  "HOME",
  "USER",
  "SHELL",
  "IFS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "BUN_OPTIONS",
  "OPENCODE_SESSION_ID",
  "OPENCODE_PASSWORD",
  "OPENCODE_FLAGS",
  "OPENCODE_CONFIG",
])

type SecretScope = "global" | "project"

export function validateEnvName(raw: string): string | undefined {
  const name = raw.trim()
  if (!name) return "กรุณากรอกชื่อตัวแปร (เช่น LINE_TOKEN, DB_PASSWORD)"
  if (!ENV_NAME_RE.test(name)) return "ชื่อตัวแปรต้องขึ้นต้นด้วยตัวอักษรหรือ _ และมีเฉพาะ A-Z, a-z, 0-9, _"
  if (RESERVED_NAMES.has(name.toUpperCase())) return `ไม่สามารถใช้ชื่อตัวแปรสงวนของระบบ (${name}) ได้`
  return undefined
}

export async function ensureEnvSecretsEnabled(client: OpenCodeClient): Promise<void> {
  const cfg = await readConfigJson()
  const exp = (cfg.experimental as Record<string, unknown> | undefined) ?? {}
  if (exp.env_secrets !== true) {
    await writeConfigJson({
      ...cfg,
      experimental: { ...exp, env_secrets: true },
    })
  }
  await client.experimental.config.update({ experimental: { env_secrets: true } })
}

async function resolveCurrentProjectID(client: OpenCodeClient): Promise<string | undefined> {
  try {
    const projects = await client.project.list()
    const cwd = path.resolve(process.cwd()).toLowerCase()
    const match = projects
      .filter((p) => {
        const root = path.resolve(p.worktree).toLowerCase()
        return cwd === root || cwd.startsWith(root + path.sep)
      })
      .toSorted((a, b) => b.worktree.length - a.worktree.length)[0]
    return match?.id
  } catch {
    return undefined
  }
}

async function promptScope(projectID: string | undefined, defaultScope: SecretScope = "global"): Promise<SecretScope | undefined> {
  if (!projectID) return "global"
  const chosen = await select<SecretScope>({
    message: "ขอบเขต (Scope) ของตัวแปร:",
    initialValue: defaultScope,
    options: [
      { value: "global", label: "Global", hint: "ใช้ได้ทุกโปรเจกต์" },
      { value: "project", label: "Project", hint: `เฉพาะโปรเจกต์ปัจจุบัน (${path.basename(process.cwd())})` },
    ],
  })
  return isCancel(chosen) ? undefined : chosen
}

async function promptSecretValue(name: string): Promise<string | undefined> {
  const val = await password({
    message: `ค่าของ ${name} (ซ่อนตัวอักษรเพื่อความปลอดภัย):`,
    validate(value) {
      if (!value || value.length === 0) return "กรุณากรอกค่าของตัวแปร"
    },
  })
  return isCancel(val) ? undefined : val
}

function formatSummaryList(items: ReadonlyArray<{ name: string; scope: SecretScope }>): string {
  if (items.length === 0) return "ยังไม่มีตัวแปรที่ตั้งค่าไว้"
  const sorted = [...items].toSorted((a, b) => a.name.localeCompare(b.name) || a.scope.localeCompare(b.scope))
  return sorted.map((item) => `• ${item.name}  [${item.scope}]  = ••••••••`).join("\n")
}

export async function listEnvSecrets(client: OpenCodeClient): Promise<void> {
  await ensureEnvSecretsEnabled(client)
  const projectID = await resolveCurrentProjectID(client)
  const items = await client.experimental.secret.list(projectID ? { projectID } : undefined)
  if (items.length === 0) {
    process.stdout.write("No environment variables configured. Run `coremindcode env` to add one.\n")
    return
  }
  const width = Math.max(...items.map((item) => item.name.length))
  for (const item of [...items].toSorted((a, b) => a.name.localeCompare(b.name))) {
    process.stdout.write(`${item.name.padEnd(width)}  (${item.scope})\n`)
  }
}

export async function runCoreMindEnv(client: OpenCodeClient): Promise<void> {
  intro("CoreMindCode — Environment Variables Manager (CRUD)")
  await ensureEnvSecretsEnabled(client)
  const projectID = await resolveCurrentProjectID(client)

  note(
    [
      "• ค่าตัวแปรจะถูกเก็บแบบ Write-only ในเครื่อง และฉีดเข้า process.env อัตโนมัติตอนรันคำสั่ง",
      "• AI จะจำเฉพาะ 'ชื่อตัวแปร' เพื่อนำไปเรียกใช้ (เช่น $VAR_NAME) โดยไม่เห็นค่าจริง",
    ].join("\n"),
    "ความปลอดภัย",
  )

  while (true) {
    const items = await client.experimental.secret.list(projectID ? { projectID } : undefined)
    note(formatSummaryList(items), `ตัวแปรที่ตั้งค่าไว้ (${items.length})`)

    const action = await select<"add" | "edit" | "delete" | "exit">({
      message: "เลือกการทำงาน:",
      options: [
        { value: "add", label: "➕ เพิ่มตัวแปรใหม่ (Add)" },
        ...(items.length > 0
          ? [
              { value: "edit" as const, label: "✏️ แก้ไขค่าตัวแปร (Update)" },
              { value: "delete" as const, label: "🗑️ ลบตัวแปร (Delete)" },
            ]
          : []),
        { value: "exit", label: "✅ เสร็จสิ้น (Exit)" },
      ],
    })

    if (isCancel(action) || action === "exit") {
      outro("บันทึกเรียบร้อย — AI จะจำชื่อตัวแปรเหล่านี้และเรียกใช้ผ่าน env อัตโนมัติใน session ถัดไป")
      return
    }

    if (action === "add") {
      const nameRaw = await text({
        message: "ชื่อตัวแปร (เช่น LINE_NOTIFY_TOKEN, DB_PASS):",
        placeholder: "MY_API_KEY",
        validate: validateEnvName,
      })
      if (isCancel(nameRaw)) continue
      const name = nameRaw.trim()
      const scope = await promptScope(projectID, "global")
      if (!scope) continue
      const value = await promptSecretValue(name)
      if (value === undefined) continue
      await client.experimental.secret.set({
        name,
        value,
        scope,
        ...(scope === "project" && projectID ? { projectID } : {}),
      })
      log.success(`บันทึก ${name} (${scope}) เรียบร้อยแล้ว`)
      continue
    }

    const picked = await select<number>({
      message: action === "edit" ? "เลือกตัวแปรที่ต้องการแก้ไขค่า:" : "เลือกตัวแปรที่ต้องการลบ:",
      options: items.map((item, idx) => ({
        value: idx,
        label: item.name,
        hint: item.scope,
      })),
    })
    if (isCancel(picked)) continue
    const target = items[picked]
    if (!target) continue

    if (action === "edit") {
      const value = await promptSecretValue(target.name)
      if (value === undefined) continue
      await client.experimental.secret.set({
        name: target.name,
        value,
        scope: target.scope,
        ...(target.scope === "project" && projectID ? { projectID } : {}),
      })
      log.success(`อัปเดตค่า ${target.name} (${target.scope}) เรียบร้อยแล้ว`)
      continue
    }

    const confirmed = await confirm({
      message: `ยืนยันการลบตัวแปร ${target.name} (${target.scope})?`,
      initialValue: false,
    })
    if (confirmed !== true) continue
    await client.experimental.secret.remove({
      name: target.name,
      scope: target.scope,
      ...(target.scope === "project" && projectID ? { projectID } : {}),
    })
    log.success(`ลบ ${target.name} (${target.scope}) เรียบร้อยแล้ว`)
  }
}
