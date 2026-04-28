import { describe, test, expect } from "bun:test"
import {
  ANCHOR_DELIMITER,
  getDelimiter,
  stripHashes,
  extractId,
  splitAnchor,
  formatLineWithHash,
  computeHashes,
  contentHash,
} from "../src/line-hashing"

describe("line-hashing", () => {
  describe("ANCHOR_DELIMITER", () => {
    test('is "§"', () => {
      expect(ANCHOR_DELIMITER).toBe("§")
    })
  })

  describe("getDelimiter", () => {
    test('returns "§"', () => {
      expect(getDelimiter()).toBe("§")
    })
  })

  describe("stripHashes", () => {
    test('removes "Apple§" prefix', () => {
      expect(stripHashes("Apple§hello world")).toBe("hello world")
    })

    test('removes "Banana§" prefix', () => {
      expect(stripHashes("Banana§foo bar")).toBe("foo bar")
    })

    test("handles empty string", () => {
      expect(stripHashes("")).toBe("")
    })

    test("handles string with no anchor", () => {
      expect(stripHashes("plain text")).toBe("plain text")
    })

    test("removes multiple anchors in multiline content", () => {
      const input = "Apple§first line\nBanana§second line"
      expect(stripHashes(input)).toBe("first line\nsecond line")
    })

    test("only removes anchors at start of word (start of line or after whitespace)", () => {
      // The regex uses \b so it matches at word boundary
      expect(stripHashes("  Apple§indented")).toBe("  indented")
    })

    test("does not remove lowercase anchors", () => {
      expect(stripHashes("apple§hello")).toBe("apple§hello")
    })

    test("does not remove anchors without delimiter", () => {
      expect(stripHashes("Apple hello")).toBe("Apple hello")
    })
  })

  describe("extractId", () => {
    test('extracts "Apple" from "Apple§content"', () => {
      expect(extractId("Apple§content")).toBe("Apple")
    })

    test("returns bare string when no delimiter", () => {
      expect(extractId("BareAnchor")).toBe("BareAnchor")
    })

    test("returns empty string for empty input", () => {
      expect(extractId("")).toBe("")
    })

    test("handles anchor with empty content", () => {
      expect(extractId("Apple§")).toBe("Apple")
    })
  })

  describe("splitAnchor", () => {
    test('splits "Apple§content" into {anchor:"Apple", content:"content"}', () => {
      expect(splitAnchor("Apple§content")).toEqual({
        anchor: "Apple",
        content: "content",
      })
    })

    test("handles missing delimiter", () => {
      expect(splitAnchor("NoDelimiter")).toEqual({
        anchor: "NoDelimiter",
        content: "",
      })
    })

    test("handles empty content after delimiter", () => {
      expect(splitAnchor("Apple§")).toEqual({
        anchor: "Apple",
        content: "",
      })
    })

    test("trims anchor part", () => {
      expect(splitAnchor("  Apple  §content")).toEqual({
        anchor: "Apple",
        content: "content",
      })
    })

    test("preserves leading whitespace in content", () => {
      expect(splitAnchor("Apple§    indented")).toEqual({
        anchor: "Apple",
        content: "    indented",
      })
    })
  })

  describe("formatLineWithHash", () => {
    test('produces "Apple§content"', () => {
      expect(formatLineWithHash("content", "Apple")).toBe("Apple§content")
    })

    test("preserves leading whitespace in content", () => {
      expect(formatLineWithHash("    def foo():", "Apple")).toBe(
        "Apple§    def foo():",
      )
    })

    test("handles empty content", () => {
      expect(formatLineWithHash("", "Apple")).toBe("Apple§")
    })
  })

  describe("computeHashes", () => {
    test("produces Uint32Array", () => {
      const hashes = computeHashes(["a", "b", "c"])
      expect(hashes).toBeInstanceOf(Uint32Array)
      expect(hashes.length).toBe(3)
    })

    test("empty string hash is 2166136261", () => {
      const hashes = computeHashes([""])
      expect(hashes[0]).toBe(2166136261)
    })

    test("'a' produces deterministic value", () => {
      const hashes = computeHashes(["a"])
      expect(hashes[0]).toBe(3826002220)
    })

    test("'b' produces different deterministic value", () => {
      const hashes = computeHashes(["b"])
      expect(hashes[0]).toBe(3876335077)
    })

    test("multiple lines have different hashes", () => {
      const hashes = computeHashes(["hello", "world", "hello"])
      expect(hashes[0]).toBe(hashes[2])
      expect(hashes[0]).not.toBe(hashes[1])
    })
  })

  describe("contentHash", () => {
    test("returns 8-char hex string", () => {
      const hash = contentHash("hello")
      expect(hash).toMatch(/^[0-9a-f]{8}$/)
    })

    test("empty string hash", () => {
      expect(contentHash("")).toBe("811c9dc5")
    })

    test("'a' hash", () => {
      expect(contentHash("a")).toBe("e40c292c")
    })

    test("same input produces same hash", () => {
      expect(contentHash("test")).toBe(contentHash("test"))
    })

    test("different inputs produce different hashes", () => {
      expect(contentHash("a")).not.toBe(contentHash("b"))
    })
  })
})
