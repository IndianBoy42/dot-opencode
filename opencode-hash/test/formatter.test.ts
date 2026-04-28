import { describe, test, expect } from "bun:test"
import {
  getDiffBlock,
  getAdditionOnlyDiffBlock,
  formatFailureMessage,
  createResultsResponse,
} from "../src/edit/formatter"
import type { AppliedEdit, FailedEdit, Edit } from "../src/edit/types"

describe("formatter", () => {
  const originalLines = ["line0", "line1", "line2", "line3", "line4", "line5", "line6"]
  const originalAnchors = ["A0", "A1", "A2", "A3", "A4", "A5", "A6"]

  describe("getDiffBlock", () => {
    test("shows context, removed, and added lines with correct prefixes", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 2,
        originalEndIdx: 3,
        startIdx: 2,
        endIdx: 3,
        edit: { anchor: "A2§line2", edit_type: "replace", end_anchor: "A3§line3", text: "new2\nnew3" },
        linesAdded: 2,
        linesDeleted: 2,
      }
      const finalLines = ["line0", "line1", "new2", "new3", "line4", "line5", "line6"]
      const finalAnchors = ["A0", "A1", "N2", "N3", "A4", "A5", "A6"]

      const diff = getDiffBlock(originalLines, originalAnchors, finalLines, finalAnchors, applied)
      const lines = diff.split("\n")

      // Context before (up to CONTEXT_LINES=3 lines before originalStartIdx=2)
      expect(lines[0]).toBe(" A0§line0")
      expect(lines[1]).toBe(" A1§line1")
      // Removed
      expect(lines[2]).toBe("-A2§line2")
      expect(lines[3]).toBe("-A3§line3")
      // Added
      expect(lines[4]).toBe("+N2§new2")
      expect(lines[5]).toBe("+N3§new3")
      // Context after
      expect(lines[6]).toBe(" A4§line4")
    })

    test("preserves unchanged lines with space prefix", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 1,
        originalEndIdx: 1,
        startIdx: 1,
        endIdx: 2,
        edit: { anchor: "A1§line1", edit_type: "insert_after", text: "new1" },
        linesAdded: 1,
        linesDeleted: 0,
      }
      const finalLines = ["line0", "line1", "new1", "line2", "line3", "line4", "line5", "line6"]
      const finalAnchors = ["A0", "A1", "N1", "A2", "A3", "A4", "A5", "A6"]

      const diff = getDiffBlock(originalLines, originalAnchors, finalLines, finalAnchors, applied)
      expect(diff).toContain(" A1§line1")
      expect(diff).toContain("+N1§new1")
    })
  })

  describe("getAdditionOnlyDiffBlock", () => {
    test("shows deletion summary instead of - lines", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 2,
        originalEndIdx: 3,
        startIdx: 2,
        endIdx: 3,
        edit: { anchor: "A2§line2", edit_type: "replace", end_anchor: "A3§line3", text: "new2\nnew3" },
        linesAdded: 2,
        linesDeleted: 2,
      }
      const finalLines = ["line0", "line1", "new2", "new3", "line4", "line5", "line6"]
      const finalAnchors = ["A0", "A1", "N2", "N3", "A4", "A5", "A6"]

      const diff = getAdditionOnlyDiffBlock(originalLines, originalAnchors, finalLines, finalAnchors, applied)
      expect(diff).not.toContain("-A2§line2")
      expect(diff).toContain("2 lines between A2§line2 and A3§line3 have been deleted")
      expect(diff).toContain("+N2§new2")
      expect(diff).toContain("+N3§new3")
    })

    test("omits deletion summary when nothing removed", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 1,
        originalEndIdx: 1,
        startIdx: 1,
        endIdx: 2,
        edit: { anchor: "A1§line1", edit_type: "insert_after", text: "new1" },
        linesAdded: 1,
        linesDeleted: 0,
      }
      const finalLines = ["line0", "line1", "new1", "line2", "line3", "line4", "line5", "line6"]
      const finalAnchors = ["A0", "A1", "N1", "A2", "A3", "A4", "A5", "A6"]

      const diff = getAdditionOnlyDiffBlock(originalLines, originalAnchors, finalLines, finalAnchors, applied)
      expect(diff).not.toContain("have been deleted")
      expect(diff).toContain("+N1§new1")
    })
  })

  describe("formatFailureMessage", () => {
    test("formats correctly with diagnostics", () => {
      const edit: Edit = { anchor: "A1§line1", edit_type: "replace", end_anchor: "A2§line2", text: "x" }
      const msg = formatFailureMessage(edit, "some error")
      expect(msg).toContain('anchor: "A1§line1"')
      expect(msg).toContain('end_anchor: "A2§line2"')
      expect(msg).toContain("Diagnostics: some error")
    })

    test("formats correctly without diagnostics", () => {
      const edit: Edit = { anchor: "A1§line1", edit_type: "replace", text: "x" }
      const msg = formatFailureMessage(edit)
      expect(msg).toContain("failed.")
      expect(msg).toContain("anchors used were incorrect")
    })
  })

  describe("createResultsResponse", () => {
    test("builds full result with summary line", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 1,
        originalEndIdx: 1,
        startIdx: 1,
        endIdx: 2,
        edit: { anchor: "A1§line1", edit_type: "insert_after", text: "new1" },
        linesAdded: 1,
        linesDeleted: 0,
      }
      const finalLines = ["line0", "line1", "new1", "line2", "line3", "line4", "line5", "line6"]
      const finalAnchors = ["A0", "A1", "N1", "A2", "A3", "A4", "A5", "A6"]

      const result = createResultsResponse(
        originalLines,
        originalAnchors,
        finalLines,
        finalAnchors,
        [applied],
        [],
      )

      expect(result).toContain("Applied 1 edit(s) successfully (+1, -0 lines)")
      expect(result).toContain("N1§new1")
    })

    test("includes failure messages", () => {
      const failed: FailedEdit = {
        edit: { anchor: "Missing§line", edit_type: "replace", text: "x" },
        error: "not found",
      }
      const result = createResultsResponse(
        originalLines,
        originalAnchors,
        originalLines,
        originalAnchors,
        [],
        [failed],
      )

      expect(result).toContain("1 edit(s) failed")
      expect(result).toContain("not found")
    })

    test("full file fallback when diff > 70% of file length", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 0,
        originalEndIdx: 6,
        startIdx: 0,
        endIdx: 6,
        edit: { anchor: "A0§line0", edit_type: "replace", end_anchor: "A6§line6", text: "n0\nn1\nn2\nn3\nn4\nn5\nn6" },
        linesAdded: 7,
        linesDeleted: 7,
      }
      const finalLines = ["n0", "n1", "n2", "n3", "n4", "n5", "n6"]
      const finalAnchors = ["N0", "N1", "N2", "N3", "N4", "N5", "N6"]

      const result = createResultsResponse(
        originalLines,
        originalAnchors,
        finalLines,
        finalAnchors,
        [applied],
        [],
      )

      expect(result).toContain("full updated file content")
      expect(result).toContain("N0§n0")
    })

    test("detects literal backslash-n in applied edits", () => {
      const applied: AppliedEdit = {
        originalStartIdx: 1,
        originalEndIdx: 1,
        startIdx: 1,
        endIdx: 1,
        edit: { anchor: "A1§line1", edit_type: "replace", text: "hello\\nworld" },
        linesAdded: 1,
        linesDeleted: 1,
      }
      const result = createResultsResponse(
        originalLines,
        originalAnchors,
        originalLines,
        originalAnchors,
        [applied],
        [],
      )

      expect(result).toContain("inserted a '\\n' literal")
    })
  })
})
