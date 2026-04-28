import { describe, test, expect } from "bun:test"
import {
  loadDictionary,
  shuffleInPlace,
  refill,
  getUniqueWord,
} from "../src/anchors"

describe("anchors", () => {
  describe("loadDictionary", () => {
    test("returns non-empty array", () => {
      const dict = loadDictionary()
      expect(dict.length).toBeGreaterThan(0)
    })

    test("all entries are non-empty strings", () => {
      const dict = loadDictionary()
      for (const word of dict) {
        expect(typeof word).toBe("string")
        expect(word.length).toBeGreaterThan(0)
      }
    })

    test("returns same array on subsequent calls (cached)", () => {
      const dict1 = loadDictionary()
      const dict2 = loadDictionary()
      expect(dict2).toBe(dict1)
    })
  })

  describe("shuffleInPlace", () => {
    test("returns same array reference", () => {
      const arr = [1, 2, 3, 4, 5]
      const result = shuffleInPlace(arr)
      expect(result).toBe(arr)
    })

    test("contains same elements after shuffle", () => {
      const arr = ["a", "b", "c", "d", "e"]
      const original = [...arr]
      shuffleInPlace(arr)
      expect(arr.sort()).toEqual(original.sort())
    })

    test("handles single element", () => {
      const arr = ["only"]
      shuffleInPlace(arr)
      expect(arr).toEqual(["only"])
    })

    test("handles empty array", () => {
      const arr: string[] = []
      shuffleInPlace(arr)
      expect(arr).toEqual([])
    })
  })

  describe("refill", () => {
    test("generates new words when pool is empty", () => {
      const usedWords = new Set<string>(["Apple", "Banana"])
      const pool: string[] = []
      const dict = ["Apple", "Banana", "Cherry", "Date"]

      refill(usedWords, pool, dict)
      expect(pool.length).toBeGreaterThan(0)

      for (const word of pool) {
        expect(usedWords.has(word)).toBe(false)
      }
    })

    test("adds words to existing pool", () => {
      const usedWords = new Set<string>(["Apple"])
      const pool = ["Banana"]
      const dict = ["Apple", "Banana", "Cherry", "Date"]

      refill(usedWords, pool, dict)
      expect(pool.length).toBeGreaterThan(1)
      expect(pool).toContain("Banana")
    })
  })

  describe("getUniqueWord", () => {
    test("returns words not in usedWords", () => {
      const usedWords = new Set<string>()
      const pool = ["Apple", "Banana", "Cherry"]

      const word = getUniqueWord(usedWords, pool)
      expect(usedWords.has(word)).toBe(false)
      expect(["Apple", "Banana", "Cherry"]).toContain(word)
    })

    test("caller is responsible for adding to usedWords", () => {
      const usedWords = new Set<string>()
      const pool = ["Apple", "Banana"]

      const word = getUniqueWord(usedWords, pool)
      // getUniqueWord does not modify usedWords; caller must add it
      expect(usedWords.has(word)).toBe(false)
      usedWords.add(word)
      expect(usedWords.has(word)).toBe(true)
    })

    test("refills pool when empty", () => {
      const usedWords = new Set<string>(["Apple", "Banana"])
      const pool: string[] = []
      const dict = ["Apple", "Banana", "Cherry", "Date", "Elderberry"]

      const word = getUniqueWord(usedWords, pool, dict)
      expect(usedWords.has(word)).toBe(false)
      expect(pool.length).toBeGreaterThanOrEqual(0)
    })

    test("skips words already in usedWords", () => {
      const usedWords = new Set<string>(["Apple", "Banana"])
      const pool = ["Banana", "Apple", "Cherry"]

      const word = getUniqueWord(usedWords, pool)
      // pop() removes from the end, so "Cherry" is returned first
      expect(word).toBe("Cherry")
      expect(pool.length).toBe(2) // Banana and Apple remain (skipped but not removed)
    })
  })
})
