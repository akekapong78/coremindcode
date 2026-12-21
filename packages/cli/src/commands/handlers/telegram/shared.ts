import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

export interface TelegramConfig {
  botToken: string
  allowedChatIds: number[]
  workdir: string
  model?: string
}

export function telegramDir() {
  return path.join(os.homedir(), ".coremindcode")
}

export function telegramConfigPath() {
  return path.join(telegramDir(), "telegram.json")
}

export function telegramPidPath() {
  return path.join(telegramDir(), "telegram.pid")
}

export async function readTelegramConfig(): Promise<TelegramConfig | undefined> {
  try {
    const raw = await fs.readFile(telegramConfigPath(), "utf8")
    const parsed = JSON.parse(raw) as Partial<TelegramConfig>
    if (!parsed.botToken || !Array.isArray(parsed.allowedChatIds)) return undefined
    return {
      botToken: parsed.botToken,
      allowedChatIds: parsed.allowedChatIds.map(Number).filter(Number.isFinite),
      workdir: parsed.workdir || process.cwd(),
      model: parsed.model,
    }
  } catch {
    return undefined
  }
}

export async function writeTelegramConfig(config: TelegramConfig) {
  await fs.mkdir(telegramDir(), { recursive: true })
  await fs.writeFile(telegramConfigPath(), JSON.stringify(config, null, 2) + "\n", "utf8")
}

export async function tgApi<T = unknown>(
  botToken: string,
  method: string,
  body?: Record<string, unknown>,
  timeoutMs = 35_000,
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    return (await res.json()) as { ok: boolean; result?: T; description?: string }
  } finally {
    clearTimeout(timer)
  }
}

export async function sendLongMessage(botToken: string, chatId: number, text: string) {
  const clean = text.trim() || "(empty response)"
  const chunkSize = 4000
  for (let i = 0; i < clean.length; i += chunkSize) {
    await tgApi(botToken, "sendMessage", {
      chat_id: chatId,
      text: clean.slice(i, i + chunkSize),
    })
  }
}
