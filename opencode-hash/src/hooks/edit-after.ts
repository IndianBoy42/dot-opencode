/**
 * Hook: augment native edit tool after execution.
 *
 * If the edit was processed as an anchored edit (file already written by
 * the before hook), we replace the output with our formatted result.
 * If it was a native edit, we reconcile anchors for the changed file.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import type { AnchorStateManager } from "../state"

/**
 * Post-edit hook. If we handled the edit in the before hook (noop marker),
 * replace the output with our anchored result. Otherwise reconcile the file.
 */
export function augmentEditAfter(
  state: AnchorStateManager,
  input: { tool: string; sessionID: string; callID: string; args: any },
  output: { title: string; output: string; metadata: any },
  directory: string,
  anchoredResult?: string,
): void {
  // If we have an anchored result from the before hook, use it
  if (anchoredResult) {
    output.output = anchoredResult
    output.title = "Anchored edit applied"
    return
  }

  // Otherwise this was a native edit; reconcile the file
  const filePath = input.args?.filePath || input.args?.path
  if (!filePath) return

  const absolutePath = (() => {
    if (filePath.startsWith("/")) return filePath
    return `${directory}/${filePath}`
  })()

  if (!state.isTracking(absolutePath, input.sessionID)) return

  try {
    const content = fs.readFileSync(absolutePath, "utf8")
    const lines = content.split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
    state.reconcile(absolutePath, lines, input.sessionID)
  } catch {
    state.clearFile(absolutePath, input.sessionID)
  }
}
