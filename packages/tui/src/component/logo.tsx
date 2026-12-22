import { TextAttributes } from "@opentui/core"
import { useTerminalDimensions } from "../util/terminal-dimensions"
import { useTheme } from "../context/theme"

const COREMIND_LINES = [
  "  ____               __  __ _           _ ",
  " / ___|___  _ __ ___|  \\/  (_)_ __   __| |",
  "| |   / _ \\| '__/ _ \\ |\\/| | | '_ \\ / _` |",
  "| |__| (_) | | |  __/ |  | | | | | | (_| |",
  " \\____\\___/|_|  \\___|_|  |_|_|_| |_|\\__,_|",
]

const CODE_LINES = [
  "  ____          _      ",
  " / ___|___   __| | ___ ",
  "| |   / _ \\ / _` |/ _ \\",
  "| |__| (_) | (_| |  __/",
  " \\____\\___/ \\__,_|\\___|",
]

export function Logo() {
  const theme = useTheme()
  const dimensions = useTerminalDimensions()

  return (
    <box alignItems="center">
      {dimensions().height < 10 ? null : dimensions().width < 44 ? (
        <box flexDirection="column" alignItems="center">
          <text fg={theme.text.base} attributes={TextAttributes.BOLD} selectable={false}>
            CoreMind Code
          </text>
          <text fg={theme.text.muted} selectable={false}>
            PEA AI Coding Agent
          </text>
        </box>
      ) : dimensions().width < 70 ? (
        <box flexDirection="column" alignItems="center">
          {COREMIND_LINES.map((line) => (
            <text fg={theme.text.muted} selectable={false}>
              {line}
            </text>
          ))}
          {CODE_LINES.map((line) => (
            <text fg={theme.text.base} attributes={TextAttributes.BOLD} selectable={false}>
              {line}
            </text>
          ))}
        </box>
      ) : (
        <box flexDirection="column" alignItems="center">
          {COREMIND_LINES.map((line, i) => (
            <box flexDirection="row">
              <text fg={theme.text.muted} selectable={false}>
                {line + " "}
              </text>
              <text fg={theme.text.base} attributes={TextAttributes.BOLD} selectable={false}>
                {CODE_LINES[i]}
              </text>
            </box>
          ))}
        </box>
      )}
    </box>
  )
}
