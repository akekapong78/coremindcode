# CoreMindCode — PEA AI Coding Agent

Clean, lightweight coding agent CLI built on OpenCode for PEA developers and trainees:
- **Zero Admin Rights:** Installs cleanly to user-space (`%LOCALAPPDATA%\coremindcode\bin` on Windows, `~/.local/bin` on macOS/Linux).
- **PEA CoreMind Built-in:** Pre-configured for `https://coremind.pea.co.th/api/v1` with interactive onboarding to guide new users through creating a Personal API Key.
- **Built-in Playwright MCP:** Automatically configures `@playwright/mcp` (uses Microsoft Edge on Windows — no extra Chromium download needed).
- **Environment Doctor & Auto-Install:** `coremindcode doctor` checks `git`, `node`, `npx`, `python`, `gh`, Edge, and CoreMind connectivity, and can auto-install missing tools (`--fix`).
- **Auto Version Check & Self-Update:** Checks GitHub Releases every 24h and updates in-place with `coremindcode update`.
- **Skills & MCP Ready:** Supports `SKILL.md` skills (`~/.claude/skills/`, `.claude/skills/`, `.opencode/skills/`) and MCP servers.
- **Built-in Telegram Remote:** Control your coding agent remotely via Telegram (`coremindcode telegram setup` / `start`).
- **Write-Only Env Variables:** Manage secrets safely via `coremindcode env` (or `/env` in TUI). AI only sees variable names and automatically references them via `process.env` / `$VAR_NAME` without exposing values.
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

# Check environment & auto-install missing tools (git, node, python, gh)
coremindcode doctor
coremindcode doctor --fix

# Temporary external network session via Bridge URL (does NOT alter default opencode.json)
coremindcode bridge https://xxxx.trycloudflare.com

# Check current version & latest GitHub Release
coremindcode version

# Check / install updates from GitHub Releases
coremindcode update --check
coremindcode update

# List models & manage MCP servers (Playwright MCP is pre-configured)
coremindcode models
coremindcode mcp list
coremindcode mcp add <name> -- <command>

# Manage encrypted environment variables (CRUD) safely without exposing values to AI
coremindcode env
coremindcode env --list

# Built-in Telegram Remote (runs in background & auto-starts on login)
coremindcode telegram setup
coremindcode telegram start
coremindcode telegram status
coremindcode telegram stop
# Supported Telegram commands: /help, /status, /cmd, /cwd, /model, /new, /session, /cancel

# Corporate Proxy / SSL CA fix (if hitting SELF_SIGNED_CERT_IN_CHAIN inside PEA)
coremindcode service set env NODE_EXTRA_CA_CERTS /path/to/cert-ca.pem
coremindcode service restart
```

### คีย์ลัดในหน้า Interactive (TUI)
- `/env` (หรือ `/secrets`) — จัดการตัวแปร Environment Variables (เพิ่ม/แก้ไข/ลบ) แบบซ่อนค่าจริง
- `/model` — สลับโมเดล CoreMind (`ctrl+f` ปักหมุด Favorite)
- `shift+tab` — สลับโหมด Agent (`Build` / `Ask` / `Plan`)
- `ctrl+p` — เปิด Command Palette คำสั่งทั้งหมด

### การใช้งาน Environment Variables อย่างปลอดภัย (`coremindcode env` / `/env`)
1. รัน `coremindcode env` ใน Terminal หรือพิมพ์ `/env` ภายในหน้าแชท (หรือเลือก **Environment variables** ใน `ctrl+p`)
2. เพิ่มชื่อตัวแปร (เช่น `LINE_TOKEN`, `DB_PASSWORD`) เลือกขอบเขต (`global` ใช้ได้ทุกโปรเจกต์ หรือ `project` เฉพาะโปรเจกต์นี้) แล้วกรอกค่า
3. ระบบจะเก็บค่าแบบ Write-only ในเครื่อง — **AI จะจำเฉพาะชื่อตัวแปร** และเรียกใช้ผ่าน `process.env` / `$VAR_NAME` อัตโนมัติในคำสั่งถัดไปโดยไม่ถามค่าจริงซ้ำ และซ่อนค่าจริงออกจาก output ของ tool ให้อัตโนมัติ

---

## ติดตั้งเครื่องมือพื้นฐาน (Node.js, Python, Git, GitHub CLI)

`coremindcode doctor --fix` สามารถตรวจและติดตั้งเครื่องมือที่ขาดให้อัตโนมัติ หรือรันสคริปต์ด้านล่างใน PowerShell ได้เลย:

### Windows — เครื่อง Domain กฟภ. (User-space ไม่ต้องใช้สิทธิ์ Admin)
```powershell
Set-ExecutionPolicy RemoteSigned -Scope CurrentUser -Force; if (!(Get-Command scoop -ErrorAction SilentlyContinue)) { irm get.scoop.sh | iex }; scoop install git python nodejs-lts gh; git --version; gh --version; python --version; node --version; npx --version
```

### Windows — เครื่องส่วนตัว (PowerShell Run as Administrator)
```powershell
Set-ExecutionPolicy RemoteSigned -Scope CurrentUser -Force; if (!(Get-Command scoop -ErrorAction SilentlyContinue)) { irm get.scoop.sh -OutFile "$env:TEMP\scoop.ps1"; & "$env:TEMP\scoop.ps1" -RunAsAdmin }; scoop install git python nodejs-lts gh; git --version; gh --version; python --version; node --version; npx --version
```

### macOS (Homebrew — ติดตั้ง Homebrew ให้อัตโนมัติถ้ายังไม่มี)
```bash
if ! command -v brew >/dev/null 2>&1; then /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"; fi; brew install git node python gh; git --version; gh --version; python3 --version; node --version; npx --version
```

---

## ถอนการติดตั้งแบบ Clean 100% (Clean Uninstall)

ลบไฟล์ binary, User PATH, config (`opencode.json`), sessions, state และ cache ออกทั้งหมด:

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/akekapong78/coremindcode/main/uninstall.ps1 | iex
```

### macOS / Linux
```bash
curl -fsSL https://raw.githubusercontent.com/akekapong78/coremindcode/main/uninstall.sh | bash
```

หรือใช้คำสั่งผ่าน CLI:
```bash
coremindcode uninstall --clean --force
```
