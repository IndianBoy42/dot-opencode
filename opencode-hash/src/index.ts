/**
 * opencode-dirac-hash-anchors — Dirac-faithful hash-anchored editing as an OpenCode plugin.
 *
 * This plugin transforms OpenCode's read/edit/write tools to follow Dirac's
 * ANCHOR§CONTENT protocol, enabling precise, token-efficient file editing
 * with stable line anchors and Myers diff reconciliation.
 */

import type {
  Plugin,
  PluginInput,
  Hooks,
} from "@opencode-ai/plugin"
import { tool } from "@opencode-ai/plugin"
import * as fs from "node:fs"

import { AnchorStateManager } from "./state"
import { ANCHOR_DELIMITER, stripHashes } from "./line-hashing"
import { resolveAbsolutePath, displayPath } from "./path"
import { resolveEdits } from "./edit/resolver"
import { formatFailureMessage, createResultsResponse } from "./edit/formatter"
import { buildEditingFilesInstructions, EDITING_INSTRUCTIONS_MARKER } from "./prompt"
import { injectAnchorsIntoReadOutput } from "./hooks/read-after"
import { processAnchoredEditBefore } from "./hooks/edit-before"
import { augmentToolDefinitions } from "./hooks/tool-definition"
import { reconcileAfterExternalEdit } from "./hooks/reconcile-after"
import type { PluginOptions as HashPluginOptions } from "./edit/types"

// Use the Zod instance from the plugin package for compatibility
const z = tool.schema

/**
 * Create the anchored edit tool definition.
 * This tool shadows the built-in `edit` with Dirac's batched anchored schema.
 */
function createAnchoredEditTool(state: AnchorStateManager, input: PluginInput, options?: HashPluginOptions) {
  const d = ANCHOR_DELIMITER
  return tool({
    description:
      "Edit one or more files by replacing, inserting after, or inserting before specific lines. " +
      "Read files first to get current anchors. Each file contains an array of edits.\n\n" +
      "EDIT TYPES:\n" +
      `1. replace: Replaces an inclusive range of lines from anchor to end_anchor.\n` +
      `2. insert_after: Inserts the provided text immediately after the line specified by anchor. end_anchor is not used.\n` +
      `3. insert_before: Inserts the provided text immediately before the line specified by anchor. end_anchor is not used.\n\n` +
      `ANCHOR RULES:\n` +
      `1. Anchors are a single opaque word (e.g., "AppleBanana") followed by ${d} and the actual line content.\n` +
      `2. For 'replace', anchors are inclusive — anchor and end_anchor and everything between will be overwritten.\n` +
      `3. Anchors are file-scoped.\n\n` +
      `BATCHING RULES:\n` +
      `You MUST batch all non-overlapping edits into a single tool call. As long as the edits do not overlap, our backend tooling guarantees safety. Multiple files can be edited in a single call also.`,
    args: {
      files: z.array(z.object({
        path: z.string().describe("Path relative to the current working directory, or absolute path."),
        edits: z.array(z.object({
          edit_type: z.enum(["replace", "insert_after", "insert_before"]),
          anchor: z.string().regex(/^[A-Za-z]+§[^\r\n]*$/),
          end_anchor: z.string().regex(/^[A-Za-z]+§[^\r\n]*$/).optional(),
          text: z.string(),
        })),
      })),
    },
    async execute(args, context) {
      const files = args.files as Array<{ path: string; edits: Array<{ edit_type: "replace" | "insert_after" | "insert_before"; anchor: string; end_anchor?: string; text: string }> }>
      const results: string[] = []
      let totalApplied = 0
      let totalFailed = 0

      for (const fileEdit of files) {
        const absolutePath = resolveAbsolutePath(fileEdit.path, context.directory)
        const dispPath = displayPath(absolutePath, context.worktree)

        // Read current file
        let content: string
        try {
          content = fs.readFileSync(absolutePath, "utf8")
        } catch (err) {
          results.push(`Error: Could not read file ${dispPath}: ${err instanceof Error ? err.message : String(err)}`)
          totalFailed += fileEdit.edits.length
          continue
        }

        const lineEnding = content.includes("\r\n") ? "\r\n" : "\n"
        const lines = content.split(/\r?\n/)
        if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()

        // Reconcile and get current anchors
        const anchors = state.reconcile(absolutePath, lines, context.sessionID)

        // Resolve all edits
        const { resolvedEdits, failedEdits } = resolveEdits(fileEdit.edits, lines, anchors)

        if (resolvedEdits.length === 0) {
          const failureMessages = failedEdits.map((f) =>
            formatFailureMessage(f.edit, f.error),
          )
          results.push(`All edits failed for ${dispPath}:\n${failureMessages.join("\n")}`)
          totalFailed += fileEdit.edits.length
          continue
        }

        // Check for strict mode
        if (options?.strictFileEdits && failedEdits.length > 0) {
          const failureMessages = failedEdits.map((f) =>
            formatFailureMessage(f.edit, f.error),
          )
          results.push(`Strict mode: rejecting all edits for ${dispPath} because ${failedEdits.length} edit(s) failed:\n${failureMessages.join("\n")}`)
          totalFailed += fileEdit.edits.length
          continue
        }

        // Apply edits in memory (bottom-to-top)
        const sortedEdits = [...resolvedEdits].sort((a, b) => b.lineIdx - a.lineIdx)
        const newLines = [...lines]
        let addedCount = 0
        let removedCount = 0

        for (const { lineIdx, endIdx, edit } of sortedEdits) {
          const cleanText = stripHashes(edit.text || "")
          const replacementLines = cleanText === "" ? [] : cleanText.split(/\r?\n/)

          let spliceIndex: number
          let removedInThisEdit: number

          if (edit.edit_type === "insert_after") {
            spliceIndex = lineIdx + 1
            removedInThisEdit = 0
          } else if (edit.edit_type === "insert_before") {
            spliceIndex = lineIdx
            removedInThisEdit = 0
          } else {
            spliceIndex = lineIdx
            removedInThisEdit = endIdx - lineIdx + 1
          }

          newLines.splice(spliceIndex, removedInThisEdit, ...replacementLines)
          addedCount += replacementLines.length
          removedCount += removedInThisEdit
        }

        // Generate diff for permission
        const finalContent = newLines.join(lineEnding)
        const diffOutput = `*** Update File: ${dispPath}\n\n<<<<<<< SEARCH\n${lines.slice(resolvedEdits[0].lineIdx, resolvedEdits[0].endIdx + 1).join("\n")}\n=======\n${stripHashes(resolvedEdits[0].edit.text)}\n>>>>>>> REPLACE`

        // Request permission
        const { Effect } = await import("effect")
        await context.ask({
          permission: "edit",
          patterns: [fileEdit.path],
          always: [],
          metadata: { filepath: dispPath, diff: diffOutput },
        }).pipe(Effect.runPromise)

        // Write the file
        try {
          fs.writeFileSync(absolutePath, finalContent + lineEnding)
        } catch (err) {
          results.push(`Error writing ${dispPath}: ${err instanceof Error ? err.message : String(err)}`)
          totalFailed += resolvedEdits.length
          continue
        }

        // Reconcile after writing
        const finalLines = finalContent.split(/\n/)
        const newAnchors = state.reconcile(absolutePath, finalLines, context.sessionID)

        // Build result with updated anchors
        const editResult = createResultsResponse(
          lines,
          anchors,
          finalLines,
          newAnchors,
          resolvedEdits.map((re) => {
            let shift = 0
            for (const other of sortedEdits) {
              if (other.lineIdx < re.lineIdx) {
                const otherRepl = stripHashes(other.edit.text || "") === "" ? 0 : stripHashes(other.edit.text).split(/\r?\n/).length
                const otherDel = other.edit.edit_type === "replace" ? other.endIdx - other.lineIdx + 1 : 0
                shift += otherRepl - otherDel
              }
            }
            const replCount = stripHashes(re.edit.text || "") === "" ? 0 : stripHashes(re.edit.text).split(/\r?\n/).length
            const delCount = re.edit.edit_type === "replace" ? re.endIdx - re.lineIdx + 1 : 0
            return {
              startIdx: re.lineIdx + shift,
              endIdx: re.lineIdx + shift + replCount - 1,
              originalStartIdx: re.lineIdx,
              originalEndIdx: re.edit.edit_type === "replace" ? re.endIdx : re.lineIdx,
              edit: re.edit,
              linesAdded: replCount,
              linesDeleted: delCount,
            }
          }),
          failedEdits,
        )

        results.push(editResult)
        totalApplied += resolvedEdits.length
        totalFailed += failedEdits.length
      }

      return results.join("\n\n---\n\n")
    },
  })
}

/**
 * The main plugin export.
 */
const diracHashAnchorsPlugin: Plugin = async (input, options) => {
  const pluginOpts: HashPluginOptions = (options as HashPluginOptions) ?? {}
  const state = new AnchorStateManager()

  return {
    // Register a custom `edit` tool that shadows the built-in one
    tool: {
      edit: createAnchoredEditTool(state, input, pluginOpts),
    },

    // Transform tool definitions sent to the LLM
    "tool.definition": async (hookInput, output) => {
      augmentToolDefinitions(hookInput, output)
    },

    // Pre-process anchored edit calls before native execution
    "tool.execute.before": async (hookInput, output) => {
      if (hookInput.tool === "edit") {
        processAnchoredEditBefore(
          state,
          hookInput,
          output,
          input.directory,
          input.worktree,
          pluginOpts.strictFileEdits,
        )
      }

      // GPT policy: block apply_patch in hash mode
      if (hookInput.tool === "apply_patch" && pluginOpts.gptPatchPolicy === "hash") {
        output.args = {}
      }
    },

    // Post-process tool execution
    "tool.execute.after": async (hookInput, output) => {
      if (hookInput.tool === "read") {
        injectAnchorsIntoReadOutput(state, hookInput, output, input.directory)
      }

      // Reconcile after write/apply_patch/legacy edit
      if (["write", "apply_patch", "multiedit", "edit"].includes(hookInput.tool)) {
        reconcileAfterExternalEdit(state, hookInput, output, input.directory)
      }
    },

    // System prompt transformation
    "experimental.chat.system.transform": async (_input, output) => {
      // Idempotent: only inject once
      if (output.system.some((item) => item.includes(EDITING_INSTRUCTIONS_MARKER))) return
      output.system.push(buildEditingFilesInstructions())
    },

    // File watcher reconciliation
    event: async ({ event }) => {
      // Handle file change events from OpenCode's event bus
      const evt = event as any
      if (evt?.type === "file.watcher.updated" || evt?.file) {
        const filePath = evt.file || evt.path
        const changeType = evt.event || evt.type
        if (filePath && typeof filePath === "string") {
          const absolutePath = resolveAbsolutePath(filePath, input.directory)
          if (changeType === "unlink" || changeType === "delete") {
            state.reset()
          } else if (changeType === "change" || changeType === "add") {
            try {
              const content = fs.readFileSync(absolutePath, "utf8")
              const lines = content.split(/\r?\n/)
              if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
              state.reconcile(absolutePath, lines)
            } catch {
              state.clearFile(absolutePath)
            }
          }
        }
      }
    },
  } satisfies Hooks
}

export default diracHashAnchorsPlugin
export { diracHashAnchorsPlugin }
