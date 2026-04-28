/**
 * Edit result formatting.
 * Ported from Dirac's EditFormatter.
 */

import { formatLineWithHash, stripHashes, getDelimiter } from "../line-hashing"
import type { Edit, AppliedEdit, FailedEdit } from "./types"

const CONTEXT_LINES = 3
const FULL_FILE_THRESHOLD = 0.7

/**
 * Generates a diff block showing removed, added, and context lines
 * with their anchors, using standard diff prefixes (-, +, space).
 */
export function getDiffBlock(
  originalLines: string[],
  originalAnchors: string[],
  finalLines: string[],
  finalAnchors: string[],
  applied: AppliedEdit,
): string {
  const { originalStartIdx, originalEndIdx, startIdx, endIdx } = applied
  const res: string[] = []

  // Context before (from original state)
  const beforeStart = Math.max(0, originalStartIdx - CONTEXT_LINES)
  for (let i = beforeStart; i < originalStartIdx; i++) {
    res.push(` ${formatLineWithHash(originalLines[i], originalAnchors[i])}`)
  }

  // Removed lines
  const finalHashesSet = new Set(finalAnchors.slice(startIdx, endIdx + 1))
  for (let i = originalStartIdx; i <= originalEndIdx; i++) {
    if (!finalHashesSet.has(originalAnchors[i])) {
      res.push(`-${formatLineWithHash(originalLines[i], originalAnchors[i])}`)
    }
  }

  // Added/neutral lines (from final state)
  const originalHashesSet = new Set(
    originalAnchors.slice(originalStartIdx, originalEndIdx + 1),
  )
  for (let i = startIdx; i <= endIdx; i++) {
    const hash = finalAnchors[i]
    const prefix = originalHashesSet.has(hash) ? " " : "+"
    res.push(`${prefix}${formatLineWithHash(finalLines[i], hash)}`)
  }

  // Context after (from final state)
  const afterEnd = Math.min(finalLines.length - 1, endIdx + CONTEXT_LINES)
  for (let i = endIdx + 1; i <= afterEnd; i++) {
    res.push(` ${formatLineWithHash(finalLines[i], finalAnchors[i])}`)
  }

  return res.join("\n")
}

/**
 * Generates an additions-only diff block.
 * Instead of showing removed lines with `-`, shows a deletion summary.
 */
export function getAdditionOnlyDiffBlock(
  originalLines: string[],
  originalAnchors: string[],
  finalLines: string[],
  finalAnchors: string[],
  applied: AppliedEdit,
): string {
  const { originalStartIdx, originalEndIdx, startIdx, endIdx, edit } = applied
  const res: string[] = []

  // Context before
  const beforeStart = Math.max(0, originalStartIdx - CONTEXT_LINES)
  for (let i = beforeStart; i < originalStartIdx; i++) {
    res.push(` ${formatLineWithHash(originalLines[i], originalAnchors[i])}`)
  }

  // Deletion summary
  const finalHashesSet = new Set(finalAnchors.slice(startIdx, endIdx + 1))
  let trulyRemovedCount = 0
  for (let i = originalStartIdx; i <= originalEndIdx; i++) {
    if (!finalHashesSet.has(originalAnchors[i])) {
      trulyRemovedCount++
    }
  }
  if (trulyRemovedCount > 0) {
    res.push(
      `${trulyRemovedCount} lines between ${edit.anchor} and ${edit.end_anchor} have been deleted`,
    )
  }

  // Added/neutral lines
  const originalHashesSet = new Set(
    originalAnchors.slice(originalStartIdx, originalEndIdx + 1),
  )
  for (let i = startIdx; i <= endIdx; i++) {
    const hash = finalAnchors[i]
    const prefix = originalHashesSet.has(hash) ? " " : "+"
    res.push(`${prefix}${formatLineWithHash(finalLines[i], hash)}`)
  }

  // Context after
  const afterEnd = Math.min(finalLines.length - 1, endIdx + CONTEXT_LINES)
  for (let i = endIdx + 1; i <= afterEnd; i++) {
    res.push(` ${formatLineWithHash(finalLines[i], finalAnchors[i])}`)
  }

  return res.join("\n")
}

/**
 * Formats a failure message for a failed edit.
 */
export function formatFailureMessage(edit: Edit, error?: string): string {
  const diagnostic = error
    ? ` Diagnostics: ${error}`
    : " This almost certainly is because the anchors used were incorrect or not in ascending order or the text supplied was incorrect. Please check again and edit again."
  return `Edit (anchor: "${edit.anchor}", end_anchor: "${edit.end_anchor}") failed.${diagnostic}`
}

/**
 * Builds the complete result response for an edit operation.
 * Includes diff blocks, failure messages, and updated anchor information.
 */
export function createResultsResponse(
  originalLines: string[],
  originalAnchors: string[],
  finalLines: string[],
  finalAnchors: string[],
  appliedEdits: AppliedEdit[],
  failedEdits: FailedEdit[],
  diffMode: "full" | "additions-only" = "full",
): string {
  const appliedDiffs: string[] = []
  let totalAdded = 0
  let totalRemoved = 0

  for (const applied of appliedEdits) {
    const { originalStartIdx, originalEndIdx, startIdx, endIdx } = applied

    // Count added/removed
    const finalHashesSet = new Set(finalAnchors.slice(startIdx, endIdx + 1))
    for (let i = originalStartIdx; i <= originalEndIdx; i++) {
      if (!finalHashesSet.has(originalAnchors[i])) totalRemoved++
    }

    const originalHashesSet = new Set(
      originalAnchors.slice(originalStartIdx, originalEndIdx + 1),
    )
    for (let i = startIdx; i <= endIdx; i++) {
      if (!originalHashesSet.has(finalAnchors[i])) totalAdded++
    }

    const diffBlock =
      diffMode === "additions-only"
        ? getAdditionOnlyDiffBlock(
            originalLines,
            originalAnchors,
            finalLines,
            finalAnchors,
            applied,
          )
        : getDiffBlock(
            originalLines,
            originalAnchors,
            finalLines,
            finalAnchors,
            applied,
          )
    appliedDiffs.push(diffBlock)
  }

  // Decide whether to return full file or diff blocks
  const totalDiffLines = appliedDiffs.reduce(
    (acc, d) => acc + d.split("\n").length,
    0,
  )
  const useFullFile =
    totalDiffLines > finalLines.length * FULL_FILE_THRESHOLD &&
    finalLines.length > 0

  const results: string[] = []
  if (useFullFile) {
    results.push(
      `Because the changes were extensive, the full updated file content with anchors is provided below to ensure clarity:\n\n${finalLines
        .map((line, i) => formatLineWithHash(line, finalAnchors[i]))
        .join("\n")}`,
    )
  } else {
    results.push(...appliedDiffs)
  }

  // Failure messages
  for (const failed of failedEdits) {
    results.push(formatFailureMessage(failed.edit, failed.error))
  }

  // Check for accidental literal \n in applied edits
  for (const applied of appliedEdits) {
    if (applied.edit.text.includes("\\n")) {
      const anchorName = applied.edit.anchor.split(getDelimiter())[0]
      const endAnchorName = applied.edit.end_anchor?.split(getDelimiter())[0]
      const endAnchorPart = endAnchorName
        ? ` and ending with ${endAnchorName}`
        : ""
      results.push(
        `Your edit starting with ${anchorName}${endAnchorPart} inserted a '\\n' literal in the code because you supplied double backslash '\\\\n'. If you meant to add a newline char instead, update it using '\\n' in the next call. You do not need escape characters in the text portion`,
      )
    }
  }

  const lineChanges = ` (+${totalAdded}, -${totalRemoved} lines)`
  const summary = `Applied ${appliedEdits.length} edit(s) successfully${lineChanges}. NOTE the UPDATED anchors below.${
    failedEdits.length > 0 ? ` ${failedEdits.length} edit(s) failed.` : ""
  }`

  return `${summary}\n\n${results.join("\n\n---\n\n")}`
}
