import type { TuiPluginModule } from "@opencode-ai/plugin/tui"
import type { Session as SessionV2 } from "@opencode-ai/sdk/v2"
import * as fs from "node:fs"
import * as path from "node:path"

type RuntimeMessage = {
  id: string
  role: "user" | "assistant"
  agent?: string
  parts?: Array<RuntimePart>
  [key: string]: unknown
}

type RuntimePart = {
  type: string
  text?: string
  filename?: string
  url?: string
  tool?: string
  state?: {
    status?: string
    title?: string
    output?: unknown
  }
  name?: string
  sessionID?: string
  [key: string]: unknown
}

function formatTranscript(messages: RuntimeMessage[]): string {
  const lines: string[] = []
  for (const msg of messages) {
    if (msg.role === "user") {
      lines.push(`## User\n`)
      for (const part of msg.parts ?? []) {
        if (part.type === "text" && part.text) lines.push(part.text)
        else if (part.type === "file") lines.push(`[File: ${part.filename ?? part.url}]`)
      }
      lines.push("")
    } else if (msg.role === "assistant") {
      lines.push(`## ${msg.agent ?? "Assistant"}\n`)
      for (const part of msg.parts ?? []) {
        if (part.type === "text" && part.text) lines.push(part.text)
        else if (part.type === "tool") {
          const title = part.state?.title ?? part.tool ?? "tool"
          lines.push(`[Tool: ${title}]`)
          if (part.state?.status === "completed" && part.state?.output) {
            const output = typeof part.state.output === "string"
              ? part.state.output
              : JSON.stringify(part.state.output, null, 2)
            lines.push("```", output, "```")
          }
        } else if (part.type === "agent") {
          lines.push(`[Agent: ${part.name} → session ${part.sessionID}]`)
        }
      }
      lines.push("")
    }
  }
  return lines.join("\n")
}

async function collectSessionTree(
  client: any,
  sessionID: string,
  visited: Set<string> = new Set(),
): Promise<Array<{ session: SessionV2; messages: RuntimeMessage[] }>> {
  if (visited.has(sessionID)) return []
  visited.add(sessionID)

  const result: Array<{ session: SessionV2; messages: RuntimeMessage[] }> = []

  let session: SessionV2 | undefined
  try {
    const sessionRes = await client.session.get({ sessionID })
    session = sessionRes.data?.session ?? sessionRes.data
  } catch {
    return result
  }

  let messages: RuntimeMessage[] = []
  try {
    const messagesRes = await client.session.messages({ sessionID })
    const raw = messagesRes.data?.messages ?? messagesRes.data ?? []
    messages = Array.isArray(raw) ? raw : []
  } catch {
    // proceed with empty messages
  }

  if (session) {
    result.push({ session, messages })
  }

  try {
    const childrenRes = await client.session.children({ sessionID })
    const children: SessionV2[] = childrenRes.data ?? []
    for (const child of children) {
      const childResults = await collectSessionTree(client, child.id, visited)
      result.push(...childResults)
    }
  } catch {
    // no children or endpoint unavailable
  }

  return result
}

export const tui: TuiPluginModule["tui"] = async (api) => {
  api.command.register(() => [
    {
      title: "Export Latest Response",
      value: "export-latest",
      description: "Export the latest agent response to a markdown file",
      category: "Export",
      slash: { name: "export", aliases: ["exp"] },

      onSelect: () => {
        const currentRoute = api.route.current
        if (currentRoute.name !== "session" || !currentRoute.params) {
          api.ui.toast({
            message: "No active session to export from",
            variant: "error",
          })
          return
        }

        const sessionID = currentRoute.params.sessionID as string
        const messages = api.state.session.messages(sessionID) as unknown as RuntimeMessage[]

        if (!messages || messages.length === 0) {
          api.ui.toast({
            message: "No messages found in session",
            variant: "error",
          })
          return
        }

        let latestAssistantMessage: RuntimeMessage | null = null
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

        const textParts = latestAssistantMessage.parts!
          .filter((part): part is RuntimePart & { type: "text"; text: string } =>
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

              if (!filename.endsWith(".md")) {
                filename += ".md"
              }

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
    {
      title: "Export Recursive",
      value: "export-recursive",
      description: "Export current session transcript and all subagent transcripts into a subdirectory",
      category: "Export",
      slash: { name: "export-recursive", aliases: ["exp-r"] },

      onSelect: () => {
        const currentRoute = api.route.current
        if (currentRoute.name !== "session" || !currentRoute.params) {
          api.ui.toast({
            message: "No active session to export from",
            variant: "error",
          })
          return
        }

        const sessionID = currentRoute.params.sessionID as string

        api.ui.dialog.replace(() =>
          api.ui.DialogPrompt({
            title: "Export Recursive",
            description: () => "Enter the directory name for the export (will be created in the workspace)",
            placeholder: "session-export",
            onConfirm: async (dirname: string) => {
              if (!dirname) {
                api.ui.toast({
                  message: "Directory name cannot be empty",
                  variant: "error",
                })
                return
              }

              const sanitized = dirname.replace(/[\\/]/g, "_")
              const outputDir = path.join(api.state.path.worktree, sanitized)

              try {
                const sessions = await collectSessionTree(api.client, sessionID)

                if (sessions.length === 0) {
                  api.ui.toast({
                    message: "No sessions found to export",
                    variant: "error",
                  })
                  return
                }

                fs.mkdirSync(outputDir, { recursive: true })

                const rootSession = sessions[0]
                const childSessions = sessions.slice(1)

                const rootContent = `# ${rootSession.session.title || "Session Transcript"}\n\nSession ID: ${rootSession.session.id}\n\n${formatTranscript(rootSession.messages)}`
                fs.writeFileSync(path.join(outputDir, "transcript.md"), rootContent, "utf-8")

                if (childSessions.length > 0) {
                  const agentsDir = path.join(outputDir, "agents")
                  fs.mkdirSync(agentsDir, { recursive: true })

                  for (const { session, messages } of childSessions) {
                    const slug = (session.slug || session.id).replace(/[^a-zA-Z0-9_-]/g, "_")
                    const agentName = (session.title || "agent").replace(/[^a-zA-Z0-9_-]/g, "_")
                    const filename = `${slug}_${agentName}.md`
                    const content = `# ${session.title || "Subagent Transcript"}\n\nSession ID: ${session.id}\nParent ID: ${session.parentID || "unknown"}\n\n${formatTranscript(messages)}`
                    fs.writeFileSync(path.join(agentsDir, filename), content, "utf-8")
                  }
                }

                const totalSessions = sessions.length
                const childCount = childSessions.length
                api.ui.toast({
                  message: `Exported ${totalSessions} session(s) (${childCount} subagent${childCount !== 1 ? "s" : ""}) to ${sanitized}/`,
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
}
