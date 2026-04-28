import { describe, test, expect } from "bun:test"
import { resolveAnchor, resolveEdits } from "../src/edit/resolver"
import type { Edit } from "../src/edit/types"

describe("resolver", () => {
  const lines = ["first line", "second line", "third line"]
  const anchors = ["Apple", "Banana", "Cherry"]

  describe("resolveAnchor", () => {
    test("valid anchor returns correct index", () => {
      const result = resolveAnchor("anchor", "Apple§first line", anchors, lines)
      expect(result.index).toBe(0)
      expect(result.error).toBeUndefined()
    })

    test("valid end_anchor returns correct index", () => {
      const result = resolveAnchor("end_anchor", "Banana§second line", anchors, lines)
      expect(result.index).toBe(1)
      expect(result.error).toBeUndefined()
    })

    test("missing anchor (empty string) returns error", () => {
      const result = resolveAnchor("anchor", "", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toBe("anchor is missing.")
    })

    test("malformed anchor (doesn't match ^[A-Z][a-zA-Z]*$) returns error", () => {
      const result = resolveAnchor("anchor", "apple§first line", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("incorrectly formatted")
    })

    test("malformed anchor with digits returns error", () => {
      const result = resolveAnchor("anchor", "Apple1§first line", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("incorrectly formatted")
    })

    test("anchor not in file returns error", () => {
      const result = resolveAnchor("anchor", "Date§some line", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("not found in the file")
    })

    test("newline in content returns error", () => {
      const result = resolveAnchor("anchor", "Apple§first\nsecond", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("newline character")
    })

    test("carriage return in content returns error", () => {
      const result = resolveAnchor("anchor", "Apple§first\rsecond", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("newline character")
    })

    test("content mismatch returns error with expected/provided", () => {
      const result = resolveAnchor("anchor", "Apple§wrong line", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("does not match")
      expect(result.error).toContain('Expected: "first line"')
      expect(result.error).toContain('Provided: "wrong line"')
    })

    test("bare anchor without delimiter has empty content and mismatches", () => {
      const result = resolveAnchor("anchor", "Apple", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("does not match")
    })

    test("bare anchor not in file returns error", () => {
      const result = resolveAnchor("anchor", "Date", anchors, lines)
      expect(result.index).toBe(-1)
      expect(result.error).toContain("not found in the file")
    })
  })

  describe("resolveEdits", () => {
    test("multiple valid edits resolve correctly", () => {
      const edits: Edit[] = [
        { anchor: "Apple§first line", edit_type: "replace", end_anchor: "Banana§second line", text: "new" },
        { anchor: "Cherry§third line", edit_type: "insert_after", text: "inserted" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(2)
      expect(result.failedEdits.length).toBe(0)
      expect(result.resolvedEdits[0].lineIdx).toBe(0)
      expect(result.resolvedEdits[0].endIdx).toBe(1)
      expect(result.resolvedEdits[1].lineIdx).toBe(2)
      expect(result.resolvedEdits[1].endIdx).toBe(2)
    })

    test("mixed valid/invalid edits split correctly", () => {
      const edits: Edit[] = [
        { anchor: "Apple§first line", edit_type: "replace", end_anchor: "Banana§second line", text: "new" },
        { anchor: "Date§missing", edit_type: "replace", end_anchor: "Date§missing", text: "new" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(1)
      expect(result.failedEdits.length).toBe(1)
      expect(result.resolvedEdits[0].lineIdx).toBe(0)
      expect(result.failedEdits[0].edit).toBe(edits[1])
    })

    test("end_anchor before anchor returns range error", () => {
      const edits: Edit[] = [
        { anchor: "Banana§second line", edit_type: "replace", end_anchor: "Apple§first line", text: "new" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(0)
      expect(result.failedEdits.length).toBe(1)
      expect(result.failedEdits[0].error).toContain("Range error")
    })

    test("insert_after does not require end_anchor", () => {
      const edits: Edit[] = [
        { anchor: "Apple§first line", edit_type: "insert_after", text: "new" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(1)
      expect(result.failedEdits.length).toBe(0)
      expect(result.resolvedEdits[0].lineIdx).toBe(0)
      expect(result.resolvedEdits[0].endIdx).toBe(0)
    })

    test("insert_before does not require end_anchor", () => {
      const edits: Edit[] = [
        { anchor: "Banana§second line", edit_type: "insert_before", text: "new" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(1)
      expect(result.failedEdits.length).toBe(0)
      expect(result.resolvedEdits[0].lineIdx).toBe(1)
      expect(result.resolvedEdits[0].endIdx).toBe(1)
    })

    test("replace with same anchor and end_anchor is valid", () => {
      const edits: Edit[] = [
        { anchor: "Apple§first line", edit_type: "replace", end_anchor: "Apple§first line", text: "new" },
      ]
      const result = resolveEdits(edits, lines, anchors)

      expect(result.resolvedEdits.length).toBe(1)
      expect(result.failedEdits.length).toBe(0)
      expect(result.resolvedEdits[0].lineIdx).toBe(0)
      expect(result.resolvedEdits[0].endIdx).toBe(0)
    })
  })
})
