/**
 * Hook: reconcile after writes, apply_patch, or legacy edits.
 *
 * When other tools (write, apply_patch, multiedit, native edit) modify
 * files, we need to reconcile anchor state so future anchored reads/edits
 * use the correct anchors.
 */

import * as fs from "node:fs"
import type { AnchorStateManager } from "../state"
import { resolveAbsolutePath } from "../path"

/**
 * Reconciles anchor state after a tool execution that may have changed files.
 * Called from `tool.execute.after` hook.
 */
export function reconcileAfterExternalEdit(
  state: AnchorStateManager,
  input: { tool: string; sessionID: string; callID: string; args: any },
  output: { title: string; output: string; metadata: any },
  directory: string,
): void {
  const tool = input.tool
  const sessionID = input.sessionID

  // Determine which files may have changed
  const affectedPaths: string[] = []

  if (tool === "write") {
    const filePath = input.args?.path || input.args?.filePath
    if (filePath) affectedPaths.push(resolveAbsolutePath(filePath, directory))
  } else if (tool === "apply_patch" || tool === "multiedit") {
    // Try to extract file paths from metadata or args
    const files = output.metadata?.files
    if (Array.isArray(files)) {
      for (const f of files) {
        if (typeof f === "string") affectedPaths.push(resolveAbsolutePath(f, directory))
      }
    }
    // Fallback: check args for path info
    if (affectedPaths.length === 0 && input.args?.path) {
      affectedPaths.push(resolveAbsolutePath(input.args.path, directory))
    }
  } else if (tool === "edit") {
    // Native edit may still fire; check if it touched a tracked file
    const filePath = input.args?.filePath || input.args?.path
    if (filePath) affectedPaths.push(resolveAbsolutePath(filePath, directory))
  }

  // Reconcile each affected file
  for (const absolutePath of affectedPaths) {
    if (!state.isTracking(absolutePath, sessionID)) continue

    try {
      const content = fs.readFileSync(absolutePath, "utf8")
      const lines = content.split(/\r?\n/)
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
      state.reconcile(absolutePath, lines, sessionID)
    } catch {
      // File may have been deleted; clear its state
      state.clearFile(absolutePath, sessionID)
    }
  }
}
