import { intro, note, outro, password, spinner, text } from "@clack/prompts"
import { Effect } from "effect"
import path from "node:path"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { ensureAutoStart, readTelegramConfig, tgApi, writeTelegramConfig } from "./shared"

export default Runtime.handler(Commands.commands.telegram.commands.setup, () =>
  Effect.promise(async () => {
    intro("CoreMindCode — Telegram Remote Setup")
    note(
      [
        "1. ทัก @BotFather บน Telegram → พิมพ์ /newbot เพื่อรับ Bot Token",
        "2. ทัก @userinfobot เพื่อดู Chat ID ของคุณ (ตัวเลข เช่น 1545252216)",
      ].join("\n"),
      "สิ่งที่ต้องเตรียม",
    )

    const existing = await readTelegramConfig()

    const tokenInput = await password({
      message: existing
        ? "วาง Telegram Bot Token ใหม่ (หรือกด Enter เพื่อใช้ค่าเดิม):"
        : "วาง Telegram Bot Token (จาก @BotFather):",
      validate(value) {
        if (!existing && (!value || !value.trim())) return "กรุณากรอก Bot Token"
      },
    })
    if (typeof tokenInput !== "string") {
      outro("ยกเลิกการตั้งค่า")
      return
    }
    const botToken = tokenInput.trim() || existing?.botToken || ""

    const spin = spinner()
    spin.start("กำลังตรวจสอบ Bot Token กับ Telegram API...")
    const me = await tgApi<{ username?: string }>(botToken, "getMe", undefined, 10_000).catch(() => ({
      ok: false,
      result: undefined,
      description: "Connection failed",
    }))
    if (me.ok && me.result?.username) {
      spin.stop(`เชื่อมต่อสำเร็จ: @${me.result.username}`)
    } else {
      spin.stop(`ไม่สามารถตรวจสอบ Bot Token ได้ (${me.description ?? "network error"}) — บันทึกค่าไว้ให้ก่อน`, 1)
    }

    const chatInput = await text({
      message: "กรอก Chat ID ที่อนุญาต (คั่นด้วยจุลภาคถ้ามีหลายคน):",
      initialValue: existing?.allowedChatIds.join(",") ?? "",
      validate(value) {
        if (!value || !value.trim()) return "กรุณากรอก Chat ID"
        const ids = value.split(",").map((v) => Number(v.trim()))
        if (ids.some((n) => !Number.isFinite(n) || n === 0)) return "Chat ID ต้องเป็นตัวเลข"
      },
    })
    if (typeof chatInput !== "string") {
      outro("ยกเลิกการตั้งค่า")
      return
    }

    const allowedChatIds = chatInput
      .split(",")
      .map((v) => Number(v.trim()))
      .filter(Number.isFinite)

    const workdirInput = await text({
      message: "โฟลเดอร์ทำงานเริ่มต้น (Working Directory):",
      initialValue: existing?.workdir ?? process.cwd(),
    })
    if (typeof workdirInput !== "string") {
      outro("ยกเลิกการตั้งค่า")
      return
    }

    await writeTelegramConfig({
      botToken,
      allowedChatIds,
      workdir: path.resolve(workdirInput.trim() || process.cwd()),
      model: existing?.model,
    })

    const autoStart = await ensureAutoStart()
    if (autoStart.ok) {
      note(`เปิดใช้งาน Auto-Start อัตโนมัติแล้ว (${autoStart.detail})`, "Auto-Start")
    } else {
      note(`ไม่สามารถตั้งค่า Auto-Start อัตโนมัติได้: ${autoStart.detail}`, "Auto-Start")
    }

    outro('ตั้งค่าเสร็จสิ้น! รัน "coremindcode telegram start" เพื่อเริ่มทำงานใน Background ได้เลย')
  }),
)
