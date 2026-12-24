import { createMemo, createSignal, onMount } from "solid-js"
import type { ExperimentalSecretListOutput } from "@opencode/client"
import { useClient } from "../context/client"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { useDialog } from "../ui/dialog"
import { DialogConfirm } from "../ui/dialog-confirm"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"

type SecretItem = ExperimentalSecretListOutput[number]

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

function validateName(raw: string): string | undefined {
  const name = raw.trim()
  if (!name) return "Variable name is required"
  if (!ENV_NAME_RE.test(name)) return "Must start with A-Z or _ and contain only A-Z, a-z, 0-9, _"
  if (RESERVED_NAMES.has(name.toUpperCase())) return `Reserved system variable: ${name}`
  return undefined
}

export function DialogEnv() {
  const client = useClient()
  const location = useLocation()
  const dialog = useDialog()
  const toast = useToast()
  const theme = useTheme().surface("dialog")
  const [items, setItems] = createSignal<SecretItem[]>([])
  const [loading, setLoading] = createSignal(true)

  const projectID = () => location.current?.project.id

  async function refresh() {
    setLoading(true)
    try {
      await client.api.experimental.config.update({ experimental: { env_secrets: true } })
      const list = await client.api.experimental.secret.list(projectID() ? { projectID: projectID() } : undefined)
      setItems([...list].toSorted((a, b) => a.name.localeCompare(b.name) || a.scope.localeCompare(b.scope)))
    } catch (error) {
      toast.error(error)
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
  })

  function openAdd() {
    dialog.replace(() => (
      <DialogPrompt
        title="Add environment variable"
        subtitle="AI will see only the variable name and use it via process.env / $VAR_NAME"
        placeholder="e.g. LINE_TOKEN, DB_PASSWORD"
        onConfirm={(rawName) => {
          const err = validateName(rawName)
          if (err) {
            toast.show({ title: "Invalid variable name", message: err, variant: "error" })
            return
          }
          const name = rawName.trim()
          const pid = projectID()
          if (pid) {
            dialog.replace(() => (
              <DialogSelect<"global" | "project">
                title={`Scope for ${name}`}
                options={[
                  { value: "global", title: "Global", description: "Available in all projects" },
                  { value: "project", title: "Project", description: "Only in current project" },
                ]}
                onSelect={(opt) => promptValue(name, opt.value)}
              />
            ))
          } else {
            promptValue(name, "global")
          }
        }}
        onCancel={() => dialog.replace(() => <DialogEnv />)}
      />
    ))
  }

  function promptValue(name: string, scope: "global" | "project") {
    dialog.replace(() => (
      <DialogPrompt
        title={`Value for ${name} (${scope})`}
        subtitle="Stored write-only; hidden from UI and AI after saving"
        placeholder="Paste secret value"
        onConfirm={async (value) => {
          if (!value) {
            toast.show({ title: "Value required", message: "Please enter a non-empty value.", variant: "error" })
            return
          }
          try {
            await client.api.experimental.secret.set({
              name,
              value,
              scope,
              ...(scope === "project" && projectID() ? { projectID: projectID() } : {}),
            })
            toast.show({ title: "Saved", message: `${name} (${scope})`, variant: "info" })
            dialog.replace(() => <DialogEnv />)
          } catch (error) {
            toast.error(error)
          }
        }}
        onCancel={() => dialog.replace(() => <DialogEnv />)}
      />
    ))
  }

  function openItemActions(item: SecretItem) {
    dialog.replace(() => (
      <DialogSelect<"edit" | "delete" | "back">
        title={`${item.name} (${item.scope})`}
        options={[
          { value: "edit", title: "Update value", description: "Rotate or replace the stored value" },
          { value: "delete", title: "Delete variable", description: "Remove this environment variable" },
          { value: "back", title: "Back" },
        ]}
        onSelect={(opt) => {
          if (opt.value === "edit") return promptValue(item.name, item.scope)
          if (opt.value === "delete") {
            dialog.replace(() => (
              <DialogConfirm
                title={`Delete ${item.name}?`}
                message={`Remove ${item.name} (${item.scope}) from environment variables?`}
                onConfirm={async () => {
                  try {
                    await client.api.experimental.secret.remove({
                      name: item.name,
                      scope: item.scope,
                      ...(item.scope === "project" && projectID() ? { projectID: projectID() } : {}),
                    })
                    toast.show({ title: "Deleted", message: `${item.name} (${item.scope})`, variant: "info" })
                  } catch (error) {
                    toast.error(error)
                  }
                  dialog.replace(() => <DialogEnv />)
                }}
                onCancel={() => dialog.replace(() => <DialogEnv />)}
              />
            ))
            return
          }
          dialog.replace(() => <DialogEnv />)
        }}
      />
    ))
  }

  const options = createMemo(() => [
    {
      value: "__add__",
      title: "+ Add new environment variable",
      footer: loading() ? "Loading…" : `${items().length} configured`,
      footerColor: theme.text.muted,
    },
    ...items().map((item) => ({
      value: `${item.scope}:${item.name}`,
      title: item.name,
      footer: `${item.scope} · ••••••••`,
      footerColor: theme.text.muted,
    })),
  ])

  return (
    <DialogSelect
      title="Environment variables"
      searchInTitle
      titlePlaceholder="Search env variables"
      options={options()}
      onSelect={(opt) => {
        if (opt.value === "__add__") return openAdd()
        const idx = items().findIndex((item) => `${item.scope}:${item.name}` === opt.value)
        const target = items()[idx]
        if (target) openItemActions(target)
      }}
    />
  )
}
