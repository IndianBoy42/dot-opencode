/**
 * Hook: validate anchors and convert to native oldString/newString before edit execution.
 *
 * This is the core of the Option B (hook-based) MVP. When the model sends
 * anchored edit parameters (files[].edits[]), this hook:
 * 1. Validates all anchors against the current file state
 * 2. Resolves anchor ranges to line indices
 * 3. Expands ranges to unique oldString/newString pairs
 * 4. Mutates the args to pass to native edit execution
 *
 * If the model sends native oldString/newString args (legacy), we pass
 * them through unchanged.
 */

import * as fs from "node:fs"
import type { AnchorStateManager } from "../state"
import { resolveAbsolutePath, displayPath } from "../path"
import { splitAnchor, stripHashes } from "../line-hashing"
import { resolveEdits } from "../edit/resolver"
import { expandToUniqueRange, convertAnchoredToNativeEdit } from "../edit/expand"
import { formatFailureMessage } from "../edit/formatter"
import type { Edit, FileEdit } from "../edit/types"

/**
 * Determines whether the edit args use the anchored schema
 * (has `files` array with `edits`) or native schema (has `oldString`/`newString`).
 */
function isAnchoredEditCall(args: any): boolean {
  return Array.isArray(args?.files) && args.files.length > 0
}

/**
 * Process anchored edit call and convert to native edit args.
 * Mutates `output.args` to contain native edit parameters.
 *
 * Returns diagnostics string if there were partial failures.
 */
export function processAnchoredEditBefore(
  state: AnchorStateManager,
  input: { tool: string; sessionID: string; callID: string },
  output: { args: any },
  directory: string,
  worktree: string,
  strictFileEdits: boolean = false,
): void {
  const args = output.args

  // If this is not an anchored call, pass through unchanged
  if (!isAnchoredEditCall(args)) return

  const files: FileEdit[] = args.files
  const sessionID = input.sessionID
  const allResults: string[] = []

  // For now, process the first file (single-file per native edit call in MVP)
  // Multi-file edits require parallel tool calls in the hook-based approach
  for (const fileEdit of files) {
    const relPath = fileEdit.path
    const absolutePath = resolveAbsolutePath(relPath, directory)
    const dispPath = displayPath(absolutePath, worktree)

    // Read current file content
    let content: string
    try {
      content = fs.readFileSync(absolutePath, "utf8")
    } catch (err) {
      allResults.push(`Error: Could not read file ${dispPath}: ${err instanceof Error ? err.message : String(err)}`)
      continue
    }

    const lineEnding = content.includes("\r\n") ? "\r\n" : "\n"
    const lines = content.split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()

    // Reconcile and get current anchors
    const anchors = state.reconcile(absolutePath, lines, sessionID)

    // Resolve all edits
    const { resolvedEdits, failedEdits } = resolveEdits(fileEdit.edits, lines, anchors)

    if (resolvedEdits.length === 0) {
      const failureMessages = failedEdits.map((f) =>
        formatFailureMessage(f.edit, f.error),
      )
      allResults.push(`All edits failed for ${dispPath}:\n${failureMessages.join("\n")}`)
      continue
    }

    // Apply edits in memory (bottom-to-top) to produce final content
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
        // replace
        spliceIndex = lineIdx
        removedInThisEdit = endIdx - lineIdx + 1
      }

      newLines.splice(spliceIndex, removedInThisEdit, ...replacementLines)
      addedCount += replacementLines.length
      removedCount += removedInThisEdit
    }

    // Write the final content
    const finalContent = newLines.join(lineEnding)

    try {
      fs.writeFileSync(absolutePath, finalContent + lineEnding)
    } catch (err) {
      allResults.push(`Error writing ${dispPath}: ${err instanceof Error ? err.message : String(err)}`)
      continue
    }

    // Reconcile after writing to get updated anchors
    const finalLines = finalContent.split(/\n/)
    const newAnchors = state.reconcile(absolutePath, finalLines, sessionID)

    // Format result with updated anchors
    const summary = `Applied ${resolvedEdits.length} edit(s) successfully (+${addedCount}, -${removedCount} lines). NOTE the UPDATED anchors below.`

    // Build anchored diff output
    const anchoredOutput = finalLines
      .map((line, i) => `${newAnchors[i]}${"\u00a7"}${line}`)
      .join("\n")

    allResults.push(`${summary}\n\n${anchoredOutput}`)

    // Append failure messages for any failed edits
    for (const failed of failedEdits) {
      allResults.push(formatFailureMessage(failed.edit, failed.error))
    }
  }

  // Replace args with a no-op for native edit (we already wrote the file)
  // We set filePath and oldString/newString to a no-op to avoid native edit
  // actually doing anything, while letting the framework see a valid edit call.
  output.args = {
    filePath: files[0]?.path ?? "",
    oldString: "__dirac_hash_anchor_noop__",
    newString: "__dirac_hash_anchor_noop__",
  }
}
