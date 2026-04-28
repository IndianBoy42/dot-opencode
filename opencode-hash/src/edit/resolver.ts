/**
 * Anchor resolution and validation.
 * Ported from Dirac's EditExecutor.resolveAnchor/resolveEdits.
 */

import {
  ANCHOR_DELIMITER,
  splitAnchor,
  stripHashes,
  getDelimiter,
} from "../line-hashing"
import type { Edit, ResolvedEdit, FailedEdit } from "./types"

const ANCHOR_EXTRACT_REGEX = /^[A-Z][a-zA-Z]*$/

/**
 * Resolves a raw anchor string against the current file content and anchor map.
 * Returns the line index on success, or an error diagnostic string.
 */
export function resolveAnchor(
  type: "anchor" | "end_anchor",
  rawAnchor: string | undefined,
  normalizedAnchors: string[],
  lines: string[],
): { index: number; error?: string } {
  const anchorRaw = rawAnchor || ""
  if (!anchorRaw.trim()) return { index: -1, error: `${type} is missing.` }

  const { anchor: anchorName, content: providedContent } = splitAnchor(anchorRaw)

  // 1. Validate anchor word format (starts with capital letter, letters only)
  if (!ANCHOR_EXTRACT_REGEX.test(anchorName)) {
    return {
      index: -1,
      error: `${type} is missing or incorrectly formatted. It must start with a single word followed by the delimiter (e.g., "Apple${ANCHOR_DELIMITER}").`,
    }
  }

  // 2. Check if the anchor exists in the file
  const index = normalizedAnchors.indexOf(anchorName)
  if (index === -1) {
    return {
      index: -1,
      error: `${type} "${anchorName}" not found in the file. Please ensure you are using the latest anchors from the most recent read tool output.`,
    }
  }

  // 3. Check for newlines in the provided code line
  if (providedContent.includes("\n") || providedContent.includes("\r")) {
    return {
      index: -1,
      error: `${type} "${anchorName}" exists, but the provided code line contains a newline character. Anchors must refer to a single line only in the format Anchor${ANCHOR_DELIMITER}{line_text}.`,
    }
  }

  // 4. Check if the code line matches the file's content
  const actualContent = lines[index]
  if (providedContent !== actualContent) {
    return {
      index: -1,
      error: `${type} "${anchorName}" exists, but the code line you provided does not match the file's content. Expected: "${actualContent}", Provided: "${providedContent}".`,
    }
  }

  return { index }
}

/**
 * Resolves all edits in a batch against the current file.
 * Returns resolved edits (with line indices) and failed edits (with diagnostics).
 */
export function resolveEdits(
  edits: Edit[],
  lines: string[],
  lineAnchors: string[],
): { resolvedEdits: ResolvedEdit[]; failedEdits: FailedEdit[] } {
  const failedEdits: FailedEdit[] = []
  const resolvedEdits: ResolvedEdit[] = []
  const normalizedAnchors = lineAnchors.map((h) => h.trim())

  for (const edit of edits) {
    const diagnostics: string[] = []
    const editType = edit.edit_type

    const { index: lineIdx, error: startError } = resolveAnchor(
      "anchor",
      edit.anchor,
      normalizedAnchors,
      lines,
    )
    if (startError) diagnostics.push(startError)

    let endIdx = lineIdx
    if (editType === "replace") {
      const { index: resolvedEndIdx, error: endError } = resolveAnchor(
        "end_anchor",
        edit.end_anchor,
        normalizedAnchors,
        lines,
      )
      if (endError) diagnostics.push(endError)
      endIdx = resolvedEndIdx
    }

    if (lineIdx !== -1 && endIdx !== -1 && endIdx < lineIdx) {
      diagnostics.push(
        "Range error: anchor must refer to a line that precedes or is the same as end_anchor.",
      )
    }

    if (diagnostics.length > 0) {
      failedEdits.push({ edit, error: diagnostics.join(" ") })
    } else {
      resolvedEdits.push({ lineIdx, endIdx, edit })
    }
  }

  return { resolvedEdits, failedEdits }
}
