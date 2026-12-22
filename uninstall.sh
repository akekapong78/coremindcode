#!/usr/bin/env bash
set -euo pipefail

KEEP_DATA=0
for arg in "$@"; do
  case "$arg" in
    --keep-data) KEEP_DATA=1 ;;
  esac
done

echo "Uninstalling CoreMindCode (clean removal)..."

# Stop running telegram bot if pid file exists
TG_PID_FILE="${HOME}/.config/opencode/telegram.pid"
if [ -f "$TG_PID_FILE" ]; then
  TG_PID="$(cat "$TG_PID_FILE" 2>/dev/null || true)"
  if [ -n "$TG_PID" ]; then
    kill "$TG_PID" 2>/dev/null || true
  fi
fi

# Remove binary and symlink
rm -rf "${HOME}/.local/share/coremindcode" "${HOME}/.local/bin/coremindcode"
echo "Removed CoreMindCode binary."

# Clean PATH entries added by install.sh
for rc in "${HOME}/.zshrc" "${HOME}/.bashrc" "${HOME}/.bash_profile" "${HOME}/.profile"; do
  if [ -f "$rc" ] && grep -Fq '.local/bin' "$rc"; then
    tmp_rc="${rc}.coremind.tmp"
    grep -Fv 'export PATH="$HOME/.local/bin:$PATH"' "$rc" > "$tmp_rc" || true
    mv "$tmp_rc" "$rc"
    echo "Cleaned PATH entry in $rc"
  fi
done

if [ "$KEEP_DATA" -eq 0 ]; then
  for d in \
    "${COREMIND_CONFIG_DIR:-}" \
    "${HOME}/.config/opencode" \
    "${HOME}/.local/share/opencode" \
    "${HOME}/.local/state/opencode" \
    "${HOME}/.cache/opencode"
  do
    if [ -n "$d" ] && [ -e "$d" ]; then
      rm -rf "$d"
      echo "Removed $d"
    fi
  done
fi

echo ""
echo "CoreMindCode completely uninstalled!"
