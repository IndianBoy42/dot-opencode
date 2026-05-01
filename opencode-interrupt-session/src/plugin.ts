import type { Plugin } from "@opencode-ai/plugin"

export const InterruptSessionPlugin: Plugin = async () => {
  return {
    "experimental.chat.messages.transform": async (_input, output) => {
      for (const msg of output.messages) {
        for (const part of msg.parts) {
          if (part.type !== "tool" || part.tool !== "task") continue
          const sessionId = part.metadata?.sessionId
          if (!sessionId) continue

          if (part.state.status === "error" && part.state.metadata?.interrupted === true) {
            part.state.error = `Tool execution aborted \u2014 task_id: ${sessionId} (pass task_id to resume)`
          } else if (part.state.status === "pending" || part.state.status === "running") {
            const now = Date.now()
            part.state = {
              ...part.state,
              status: "error",
              error: `[Tool execution was interrupted \u2014 task_id: ${sessionId} (pass task_id to resume)]`,
              metadata: { ...(part.state as any).metadata, interrupted: true },
              time: { start: now, end: now },
            }
          }
        }
      }
    },
  }
}
