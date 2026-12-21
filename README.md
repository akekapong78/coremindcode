# CoreMindCode — PEA AI Coding Agent

Clean, lightweight coding agent CLI built on OpenCode for PEA developers and trainees:
- **Zero Admin Rights:** Installs cleanly to user-space (`%LOCALAPPDATA%\coremindcode\bin` on Windows, `~/.local/bin` on macOS/Linux).
- **PEA CoreMind Built-in:** Pre-configured for `https://coremind.pea.co.th/api/v1` with interactive onboarding to guide new users through creating a Personal API Key.
- **Skills & MCP Ready:** Supports `SKILL.md` skills (`~/.claude/skills/`, `.claude/skills/`, `.opencode/skills/`) and MCP servers.
- **Built-in Telegram Remote:** Control your coding agent remotely via Telegram (`coremindcode telegram setup` / `start`).
- **Clean & Safe:** Session sharing, OpenCode web/remote servers, auto-update, and third-party provider clutter are removed.

---

## Quick Install

### Windows (PowerShell — No Admin Required)
```powershell
irm https://raw.githubusercontent.com/akekapong78/coremindcode/main/install.ps1 | iex
```
Or if you cloned this repo locally:
```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

### macOS / Linux
```bash
curl -fsSL https://raw.githubusercontent.com/akekapong78/coremindcode/main/install.sh | bash
```

---

## ขั้นตอนขอ CoreMind Personal API Key (สำหรับผู้ใช้งานใหม่)
1. เปิดเว็บ `https://coremind.pea.co.th` (หากอยู่นอกสำนักงาน ให้เชื่อมต่อ **PEA VPN** ก่อน)
2. เข้าสู่ระบบด้วย **PEA Account (Keycloak)**
3. คลิกที่ **รูปโปรไฟล์** (มุมขวาบน) → **การตั้งค่า (Settings)** → **บัญชี (Account)**
4. ที่หัวข้อ **คีย์ API** กด **แสดง** → **สร้างคีย์ใหม่** แล้วคัดลอก API Key (`sk-...`)
5. รัน `coremindcode` (หรือ `coremindcode setup`) แล้ววาง API Key เพื่อเลือกโมเดลเริ่มต้น

---

## Usage

```bash
# Start interactive coding agent
coremindcode

# Re-run CoreMind API key & model setup
coremindcode setup

# One-shot prompt (for scripting / automation)
coremindcode run "Create a responsive landing page in index.html"

# Built-in Telegram Remote
coremindcode telegram setup
coremindcode telegram start
coremindcode telegram status
coremindcode telegram stop
```
