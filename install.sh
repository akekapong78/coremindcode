#!/usr/bin/env bash
set -euo pipefail

REPO="${COREMINDCODE_REPO:-akekapong78/coremindcode}"
INSTALL_DIR="${HOME}/.local/share/coremindcode/bin"
BIN_LINK="${HOME}/.local/bin/coremindcode"

mkdir -p "$INSTALL_DIR" "${HOME}/.local/bin"

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ARCH="x64" ;;
  arm64|aarch64) ARCH="arm64" ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

ASSET="coremindcode-${OS}-${ARCH}"
TARGET="${INSTALL_DIR}/coremindcode"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_BIN="${SCRIPT_DIR}/packages/cli/dist/cli-${OS}-${ARCH}/bin/coremindcode"

if [ -f "$LOCAL_BIN" ]; then
  echo "Using local build: $LOCAL_BIN"
  cp "$LOCAL_BIN" "$TARGET"
else
  URL="https://github.com/${REPO}/releases/latest/download/${ASSET}"
  echo "Downloading ${URL}..."
  curl -fsSL "$URL" -o "$TARGET"
fi

chmod +x "$TARGET"
ln -sf "$TARGET" "$BIN_LINK"

echo ""
echo "CoreMindCode installed to ${BIN_LINK}"
if ! echo "$PATH" | tr ':' '\n' | grep -qx "${HOME}/.local/bin"; then
  echo "Add ~/.local/bin to your PATH: export PATH=\"\$HOME/.local/bin:\$PATH\""
fi
echo "Run 'coremindcode setup' to configure your PEA CoreMind API Key."
