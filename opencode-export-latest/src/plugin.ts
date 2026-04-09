import type { TuiPlugin, TuiPluginApi } from "@opencode-ai/plugin"
import * as fs from "node:fs"
import * as path from "node:path"

export const tui: TuiPlugin = async (api: TuiPluginApi) => {
  const unregister = api.command.register(() => [
    {
      title: "Export Latest Response",
      value: "export-latest",
      description: "Export the latest agent response to a markdown file",
      category: "Export",
      slash: { name: "export", aliases: ["exp"] },

      onSelect: () => {
        // Get current session
        const currentRoute = api.route.current
        if (currentRoute.name !== "session") {
          api.ui.toast({
            message: "No active session to export from",
            variant: "error",
          })
          return
        }

        const sessionID = currentRoute.params.sessionID
        const messages = api.state.session.messages(sessionID)

        if (!messages || messages.length === 0) {
          api.ui.toast({
            message: "No messages found in session",
            variant: "error",
          })
          return
        }

        // Find the latest agent response (last assistant message)
        let latestAssistantMessage = null
        for (let i = messages.length - 1; i >= 0; i--) {
          const msg = messages[i]
          if (msg.role === "assistant" && msg.parts && msg.parts.length > 0) {
            latestAssistantMessage = msg
            break
          }
        }

        if (!latestAssistantMessage) {
          api.ui.toast({
            message: "No agent response found to export",
            variant: "error",
          })
          return
        }

        // Extract text content from the message parts
        const textParts = latestAssistantMessage.parts
          .filter((part): part is { type: "text"; text: string } =>
            part.type === "text" && typeof part.text === "string"
          )
          .map(part => part.text)

        if (textParts.length === 0) {
          api.ui.toast({
            message: "No text content found in the latest response",
            variant: "error",
          })
          return
        }

        const content = textParts.join("\n\n")

        // Show prompt dialog for filename
        api.ui.dialog.replace(() =>
          api.ui.DialogPrompt({
            title: "Export Latest Response",
            description: () => "Enter the filename for the export (will be saved as .md in the workspace)",
            placeholder: "response-export.md",
            onConfirm: async (filename: string) => {
              if (!filename) {
                api.ui.toast({
                  message: "Filename cannot be empty",
                  variant: "error",
                })
                return
              }

              // Ensure .md extension
              if (!filename.endsWith(".md")) {
                filename += ".md"
              }

              // Sanitize filename (remove path traversal attempts)
              const sanitized = filename.replace(/[\\/]/g, "_")
              const outputPath = path.join(api.state.path.worktree, sanitized)

              try {
                fs.writeFileSync(outputPath, content, "utf-8")
                api.ui.toast({
                  message: `Exported to ${sanitized}`,
                  variant: "success",
                })
              } catch (err) {
                api.ui.toast({
                  message: `Failed to export: ${err instanceof Error ? err.message : String(err)}`,
                  variant: "error",
                })
              }
            },
            onCancel: () => {
              api.ui.dialog.clear()
            },
          })
        )
      },
    },
  ])

  return () => unregister()
}
