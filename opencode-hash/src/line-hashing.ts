/**
 * Line hashing utilities for the hash-anchor protocol.
 * Ported from Dirac's src/shared/utils/line-hashing.ts and src/utils/line-hashing.ts.
 */

/** The delimiter between anchor word and line content. */
export const ANCHOR_DELIMITER = "§"

/**
 * Returns the centralized delimiter used to separate anchors from content.
 */
export function getDelimiter(): string {
  return ANCHOR_DELIMITER
}

/**
 * Escape special regex characters in a string.
 */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Strips hash prefixes from a content string.
 * Removes patterns like "Apple§" from each line.
 * Anchors are guaranteed to start with a capital letter.
 */
export function stripHashes(content: string): string {
  if (!content) return ""
  const delimiterRegex = new RegExp(
    `\\b[A-Z][a-zA-Z]*?${escapeRegExp(ANCHOR_DELIMITER)}`,
    "g",
  )
  return content.replace(delimiterRegex, "")
}

/**
 * Extracts the anchor word from a line reference.
 * Handles both "ANCHOR" and "ANCHOR§CONTENT" formats.
 */
export function extractId(ref: string): string {
  if (!ref) return ""
  const delimiterIndex = ref.indexOf(ANCHOR_DELIMITER)
  return delimiterIndex === -1 ? ref : ref.substring(0, delimiterIndex)
}

/**
 * Splits a raw anchor string into its anchor word and content parts.
 * E.g. "Apple§    def process(data):" → { anchor: "Apple", content: "    def process(data):" }
 */
export function splitAnchor(rawAnchor: string): {
  anchor: string
  content: string
} {
  const delimiterIndex = rawAnchor.indexOf(ANCHOR_DELIMITER)
  if (delimiterIndex === -1) {
    return { anchor: rawAnchor.trim(), content: "" }
  }
  return {
    anchor: rawAnchor.substring(0, delimiterIndex).trim(),
    content: rawAnchor.substring(delimiterIndex + ANCHOR_DELIMITER.length),
  }
}

/**
 * Formats a single line with its hash prefix.
 * E.g. formatLineWithHash("    def foo():", "Apple") → "Apple§    def foo():"
 */
export function formatLineWithHash(content: string, anchor: string): string {
  return `${anchor}${ANCHOR_DELIMITER}${content}`
}

/**
 * Computes FNV-1a 32-bit hashes for an array of lines.
 * Matches Dirac's AnchorStateManager.computeHashes exactly.
 */
export function computeHashes(lines: string[]): Uint32Array {
  const hashes = new Uint32Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    let h = 2166136261
    for (let j = 0; j < line.length; j++) {
      h = Math.imul(h ^ line.charCodeAt(j), 16777619)
    }
    hashes[i] = h >>> 0
  }
  return hashes
}

/**
 * Generates a hex content hash for a single string (8 chars, FNV-1a).
 * Used for diff generation and debugging, not for anchor assignment.
 */
export function contentHash(content: string): string {
  let h = 2166136261
  for (let i = 0; i < content.length; i++) {
    h = Math.imul(h ^ content.charCodeAt(i), 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}
