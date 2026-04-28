/**
 * Hook: inject anchors into built-in read output.
 *
 * When the built-in `read` tool returns file content with line-number
 * prefixes (e.g., "1: content"), this hook reconciles the file against
 * the anchor state and replaces the content with ANCHOR§CONTENT lines.
 */

import * as fs from "node:fs"
import type { AnchorStateManager } from "../state"
import { formatLineWithHash } from "../line-hashing"
import { resolveAbsolutePath } from "../path"

/**
 * Injects hash anchors into the built-in read tool output.
 * Called from `tool.execute.after` hook for the `read` tool.
 */
export function injectAnchorsIntoReadOutput(
  state: AnchorStateManager,
  input: { tool: string; sessionID: string; callID: string; args: any },
  output: { title: string; output: string; metadata: any },
  directory: string,
): void {
  const args = input.args
  const filePath = args?.filePath
  if (!filePath) return

  const absolutePath = resolveAbsolutePath(filePath, directory)

  // Read the actual file content from disk
  let content: string
  try {
    content = fs.readFileSync(absolutePath, "utf8")
  } catch {
    // If we can't read the file, leave the output unchanged
    return
  }

  // Skip binary files (simple heuristic: check for null bytes in first 8KB)
  const sample = content.substring(0, 8192)
  if (sample.includes("\0")) return

  const lines = content.split(/\r?\n/)

  // Remove trailing empty line that comes from trailing newline in file
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop()
  }

  // Reconcile the full file
  const anchors = state.reconcile(absolutePath, lines, input.sessionID)

  // Apply offset/limit if specified
  const offset = args?.offset ?? 1
  const limit = args?.limit ?? lines.length
  const startIdx = Math.max(0, offset - 1)
  const endIdx = Math.min(lines.length, startIdx + limit)

  // Build anchored content (no line-number prefixes)
  const anchoredLines: string[] = []
  for (let i = startIdx; i < endIdx; i++) {
    anchoredLines.push(formatLineWithHash(lines[i], anchors[i]))
  }

  // Replace the output content with anchored lines
  // The native read output format is line-numbered; we replace it wholesale.
  output.output = anchoredLines.join("\n")
}
