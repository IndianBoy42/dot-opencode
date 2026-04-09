import type { Plugin } from "@opencode-ai/plugin"
import type { Part, TextPartInput, SessionMessagesResponse } from "@opencode-ai/sdk"

const BTW_SYSTEM_PROMPT = `You are answering a side question about the current conversation.
Answer concisely based ONLY on what you know from the conversation context.
You have NO tool access - answer from context alone.
If you don't know, say so. Do not make up information.
Keep answers brief and direct.`

const BTW_PREFIX = "/btw"

export const BtwPlugin: Plugin = async (ctx) => {
  const activeBtwSessions = new Set<string>()

  return {
    config: async (config) => {
      config.command = config.command || {}
      config.command["btw"] = {
        description: "Ask a side question about the current conversation",
        template: `${BTW_PREFIX} $ARGUMENTS`,
      }
    },

    "chat.message": async (input, output) => {
      const sessionID = input.sessionID

      const text = output.parts
        .filter(
          (p): p is typeof p & { type: "text"; text: string } =>
            p.type === "text" && typeof p.text === "string"
        )
        .map((p) => p.text)
        .join("\n")

      if (!text.startsWith(`${BTW_PREFIX} `) && text !== BTW_PREFIX) return

      const question = text.slice(BTW_PREFIX.length).trim()
      if (!question) return

      activeBtwSessions.add(sessionID)

      try {
        const messagesResult = await ctx.client.session.messages({
          path: { id: sessionID },
        })

        const messagesData = (messagesResult as { data?: SessionMessagesResponse }).data ?? []
        const currentMessageID = output.message.id

        const contextText = messagesData
          .filter((m) => m.info.id !== currentMessageID)
          .map((m) => {
            const parts = m.parts
              .filter(
                (p): p is typeof p & { type: "text" } =>
                  p.type === "text" && typeof p.text === "string"
              )
              .map((p) => p.text)
              .join("\n")
            return parts
          })
          .filter((t) => t.length > 0)
          .join("\n\n")

        const btwPrompt = `Side question: ${question}\n\nConversation context:\n${contextText}`

        const response = await ctx.client.session.prompt({
          path: { id: sessionID },
          body: {
            parts: [
              {
                type: "text",
                text: btwPrompt,
                synthetic: true,
              } satisfies TextPartInput,
            ],
            system: BTW_SYSTEM_PROMPT,
            model: input.model
              ? {
                  providerID: input.model.providerID,
                  modelID: input.model.modelID,
                }
              : undefined,
            agent: input.agent,
            noReply: false,
          },
        })

        const responseData = (response as { data?: { parts?: Part[] } }).data
        const answer = responseData?.parts
          ?.filter(
            (p): p is typeof p & { type: "text" } =>
              p.type === "text" && typeof p.text === "string"
          )
          .map((p) => p.text)
          .join("\n")

        if (answer) {
          const btwPart: Part = {
            type: "text",
            id: `btw-${Date.now()}`,
            sessionID,
            messageID: output.message.id,
            text: `\n[btw] ${answer}`,
            synthetic: true,
          }
          output.parts.push(btwPart)
        }
      } catch (error) {
        const errorPart: Part = {
          type: "text",
          id: `btw-error-${Date.now()}`,
          sessionID,
          messageID: output.message.id,
          text: `\n[btw] Error: ${error instanceof Error ? error.message : String(error)}`,
          synthetic: true,
        }
        output.parts.push(errorPart)
      } finally {
        activeBtwSessions.delete(sessionID)
      }
    },

    "experimental.chat.messages.transform": async (_input, output) => {
      const messages = output.messages
      const btwIndex = messages.findIndex((m) => {
        const text = m.parts
          .filter(
            (p): p is typeof p & { type: "text" } =>
              p.type === "text" && typeof p.text === "string"
          )
          .map((p) => p.text)
          .join("\n")
        return text.startsWith(`${BTW_PREFIX} `) || text === BTW_PREFIX
      })

      if (btwIndex !== -1) {
        messages.splice(btwIndex, 1)
      }
    },

    event: async ({ event }) => {
      if (event.type === "session.deleted") {
        activeBtwSessions.delete(event.properties.info.id)
      }
    },
  }
}
