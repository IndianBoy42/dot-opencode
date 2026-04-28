import { describe, test, expect } from "bun:test"
import { expandToUniqueRange, convertAnchoredToNativeEdit } from "../src/edit/expand"
import type { Edit } from "../src/edit/types"

describe("expand", () => {
  describe("expandToUniqueRange", () => {
    test("unique single-line replacement", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const result = expandToUniqueRange(lines, 1, 1, ["xxx"])
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("bbb")
      expect(result.newString).toBe("xxx")
      expect(result.replaceAll).toBe(false)
    })

    test("expansion when line appears twice in file", () => {
      const lines = ["aaa", "bbb", "ccc", "bbb", "ddd"]
      const result = expandToUniqueRange(lines, 1, 1, ["xxx"])
      expect("error" in result).toBe(false)
      if ("error" in result) return
      // "bbb" appears twice, so it should expand until unique
      expect(result.oldString).toBe("aaa\nbbb\nccc")
      expect(result.newString).toBe("aaa\nxxx\nccc")
    })

    test("expansion when duplicate spans larger range", () => {
      const lines = ["aaa", "bbb", "ccc", "aaa", "bbb", "ccc"]
      const result = expandToUniqueRange(lines, 0, 2, ["xxx"])
      expect("error" in result).toBe(false)
      if ("error" in result) return
      // Expands outward until oldString is unique
      expect(result.oldString).toBe("aaa\nbbb\nccc\naaa\nbbb")
      expect(result.newString).toBe("xxx\naaa\nbbb")
    })

    test("expansion to entire file when needed", () => {
      const lines = ["aaa", "bbb", "aaa", "bbb"]
      const result = expandToUniqueRange(lines, 0, 1, ["xxx"])
      expect("error" in result).toBe(false)
      if ("error" in result) return
      // Whole file is always unique within itself
      expect(result.oldString).toBe("aaa\nbbb\naaa\nbbb")
      expect(result.newString).toBe("xxx\naaa\nbbb")
    })

    test("handles empty replacement lines", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const result = expandToUniqueRange(lines, 1, 1, [])
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("bbb")
      expect(result.newString).toBe("")
    })

    test("uses custom line ending", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const result = expandToUniqueRange(lines, 0, 1, ["xxx"], "\r\n")
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("aaa\r\nbbb")
    })
  })

  describe("convertAnchoredToNativeEdit", () => {
    test("replace edit", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const edit: Edit = { anchor: "A§bbb", edit_type: "replace", end_anchor: "A§bbb", text: "xxx" }
      const result = convertAnchoredToNativeEdit(lines, { lineIdx: 1, endIdx: 1, edit })
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("bbb")
      expect(result.newString).toBe("xxx")
    })

    test("insert_before conversion", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const edit: Edit = { anchor: "A§bbb", edit_type: "insert_before", text: "xxx" }
      const result = convertAnchoredToNativeEdit(lines, { lineIdx: 1, endIdx: 1, edit })
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("bbb")
      expect(result.newString).toBe("xxx\nbbb")
    })

    test("insert_after conversion", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const edit: Edit = { anchor: "A§bbb", edit_type: "insert_after", text: "xxx" }
      const result = convertAnchoredToNativeEdit(lines, { lineIdx: 1, endIdx: 1, edit })
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.oldString).toBe("bbb")
      expect(result.newString).toBe("bbb\nxxx")
    })

    test("strips accidental anchors from text", () => {
      const lines = ["aaa", "bbb", "ccc"]
      const edit: Edit = { anchor: "A§bbb", edit_type: "replace", end_anchor: "A§bbb", text: "Apple§xxx" }
      const result = convertAnchoredToNativeEdit(lines, { lineIdx: 1, endIdx: 1, edit })
      expect("error" in result).toBe(false)
      if ("error" in result) return
      expect(result.newString).toBe("xxx")
    })
  })
})
