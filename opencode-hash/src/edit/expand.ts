/**
 * Unique oldString/newString expansion for hook-based native edit conversion.
 *
 * The hook-based MVP (Option B) must convert anchored ranges into
 * oldString/newString pairs that are unique in the file so OpenCode's
 * native search/replace can find them unambiguously.
 *
 * Strategy: expand the anchored range outward with unchanged context lines
 * until the combined oldString occurs exactly once in the file.
 */

import { stripHashes } from "../line-hashing"

/**
 * Result of expanding an anchored edit into oldString/newString.
 */
export interface ExpandedEdit {
  oldString: string
  newString: string
  replaceAll: false
}

/**
 * Expands an anchored range into a unique oldString/newString pair.
 *
 * @param lines - All lines of the current file
 * @param startIdx - Start line index of the replacement range
 * @param endIdx - End line index (inclusive) of the replacement range
 * @param replacementLines - The new lines to insert
 * @param lineEnding - The line ending to use ("\n" or "\r\n")
 * @returns An ExpandedEdit with unique oldString, or an error if irreducibly duplicated
 */
export function expandToUniqueRange(
  lines: string[],
  startIdx: number,
  endIdx: number,
  replacementLines: string[],
  lineEnding: string = "\n",
): ExpandedEdit | { error: string } {
  const join = (arr: string[], s: number, e: number) =>
    arr.slice(s, e + 1).join(lineEnding)

  // Try expanding outward symmetrically until oldString is unique
  let expandedStart = startIdx
  let expandedEnd = endIdx

  while (true) {
    const oldString = join(lines, expandedStart, expandedEnd)

    // Check uniqueness: count occurrences of oldString in the full file
    const fullContent = lines.join(lineEnding)
    let count = 0
    let searchFrom = 0
    while (true) {
      const idx = fullContent.indexOf(oldString, searchFrom)
      if (idx === -1) break
      count++
      searchFrom = idx + 1
    }

    if (count === 1) {
      // Unique! Build newString with the same context wrapper.
      const beforeContext = join(lines, expandedStart, startIdx - 1)
      const afterContext = join(lines, endIdx + 1, expandedEnd)

      let newString = ""
      if (beforeContext) newString += beforeContext + lineEnding
      newString += replacementLines.join(lineEnding)
      if (afterContext) newString += lineEnding + afterContext

      return { oldString, newString, replaceAll: false }
    }

    // Not unique — expand outward
    const canExpandBefore = expandedStart > 0
    const canExpandAfter = expandedEnd < lines.length - 1

    if (!canExpandBefore && !canExpandAfter) {
      // We've expanded to the entire file and it's still not unique.
      // This means the whole file text appears more than once, which is
      // irreducibly duplicated.
      return {
        error:
          "The anchored range could not be uniquely targeted because duplicate content spans the entire file. " +
          "Consider using write to overwrite the complete file.",
      }
    }

    // Expand symmetrically, preferring before then after
    if (canExpandBefore) expandedStart--
    else if (canExpandAfter) expandedEnd++
    if (canExpandAfter) expandedEnd++
    // If we expanded before but not after, that's fine too
  }
}

/**
 * Converts resolved anchored edits into native edit oldString/newString pairs.
 * For insert_before/insert_after, generates a unique context range that includes
 * the insertion point.
 */
export function convertAnchoredToNativeEdit(
  lines: string[],
  resolvedEdit: { lineIdx: number; endIdx: number; edit: import("./types").Edit },
  lineEnding: string = "\n",
): ExpandedEdit | { error: string } {
  const { lineIdx, endIdx, edit } = resolvedEdit
  const editType = edit.edit_type

  // Strip any accidental anchors from text
  const cleanText = stripHashes(edit.text || "")
  const replacementLines = cleanText === "" ? [] : cleanText.split(/\r?\n/)

  if (editType === "insert_before") {
    // Insert before lineIdx: we need the target line as context
    // oldString = the target line, newString = inserted lines + target line
    const targetLine = lines[lineIdx]
    const newLines = [...replacementLines, targetLine]
    return expandToUniqueRange(
      lines,
      lineIdx,
      lineIdx,
      newLines,
      lineEnding,
    )
  }

  if (editType === "insert_after") {
    // Insert after lineIdx: we need the target line as context
    // oldString = the target line, newString = target line + inserted lines
    const targetLine = lines[lineIdx]
    const newLines = [targetLine, ...replacementLines]
    return expandToUniqueRange(
      lines,
      lineIdx,
      lineIdx,
      newLines,
      lineEnding,
    )
  }

  // replace: straightforward range replacement
  return expandToUniqueRange(
    lines,
    lineIdx,
    endIdx,
    replacementLines,
    lineEnding,
  )
}
