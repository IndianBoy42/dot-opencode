/**
 * Unified diff generation for permission metadata and result formatting.
 */

export function unifiedDiff(
  original: string,
  modified: string,
  filePath: string,
): string {
  const linesA = original.split(/\r?\n/)
  const linesB = modified.split(/\r?\n/)

  // Simple line diff for generating readable output
  const result: string[] = []
  result.push(`--- a/${filePath}`)
  result.push(`+++ b/${filePath}`)

  let i = 0
  let j = 0
  while (i < linesA.length || j < linesB.length) {
    if (i < linesA.length && j < linesB.length && linesA[i] === linesB[j]) {
      result.push(` ${linesA[i]}`)
      i++
      j++
    } else {
      // Find the end of the changed region
      const changeStart = Math.min(i, j) + 1
      let removed = 0
      let added = 0

      while (i < linesA.length && (j >= linesB.length || linesA[i] !== linesB[j])) {
        result.push(`-${linesA[i]}`)
        i++
        removed++
      }
      while (j < linesB.length && (i >= linesA.length || linesA[i] !== linesB[j])) {
        result.push(`+${linesB[j]}`)
        j++
        added++
      }
    }
  }

  return result.join("\n")
}
