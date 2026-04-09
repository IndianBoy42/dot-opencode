import type { Plugin } from "@opencode-ai/plugin"
import { tool } from "@opencode-ai/plugin"
import path from "path"
export const ExportPlugin: Plugin = async (ctx) => {
  return {
    config: async (config) => {
      config.command = config.command || {}
      config.command["export-latest"] = {
        description: "Export the latest assistant response to a markdown file",
        template: `Call export_response with the filename argument: $ARGUMENTS`,
      }
    },
    tool: {
      export_response: tool({
        description: "Export the latest assistant response to a markdown file",
        args: {
          filename: tool.schema.string().describe("Filename to export to (relative to worktree)"),
        },
        async execute(args, ctx) {
          const response = await ctx.client.session.messages({
            path: { id: ctx.sessionID },
            query: { limit: 10 },
          })
          const messages = response.data ?? []
          // Find the latest assistant message with text content
          let lastAssistantText = ""
          for (let i = messages.length - 1; i >= 0; i--) {
            const msg = messages[i]
            if (msg.info.role !== "assistant") continue
            const textParts = msg.parts.filter(
              (p): p is typeof p & { type: "text"; text: string } =>
                p.type === "text" && !p.synthetic && typeof p.text === "string"
            )
            if (textParts.length > 0) {
              lastAssistantText = textParts.map((p) => p.text).join("\n\n")
              break
            }
          }
          if (!lastAssistantText) {
            return "No assistant response found to export."
          }
          const filepath = path.join(ctx.worktree, args.filename)
          try {
            await Bun.write(filepath, lastAssistantText)
            return `Exported to ${args.filename}`
          } catch (err) {
            return `Failed: ${err instanceof Error ? err.message : String(err)}`
          }
        },
      }),
    },
  }
}
