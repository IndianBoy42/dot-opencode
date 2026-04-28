/**
 * Anchor dictionary loading, shuffling, and unique word pool management.
 * Ported from Dirac's AnchorStateManager dictionary/refill logic.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import { fileURLToPath } from "node:url"

let _dictionary: string[] | undefined = undefined

/**
 * Loads the anchor dictionary from the bundled hash_anchors.txt file.
 * The dictionary is loaded once and cached for the process lifetime.
 */
export function loadDictionary(): string[] {
  if (_dictionary !== undefined) return _dictionary

  // Resolve relative to this source file's directory
  const thisDir = path.dirname(fileURLToPath(import.meta.url))
  const dictionaryPath = path.join(thisDir, "hash_anchors.txt")
  // Fail loudly if the dictionary is missing — it's required for operation.
  _dictionary = fs.readFileSync(dictionaryPath, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
  return _dictionary
}

/**
 * Shuffles an array in place using Fisher-Yates.
 * Returns the same array reference for convenience.
 */
export function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * Refills the available pool when it's exhausted.
 * Generates up to 10,000 unique two-word combinations,
 * falling back to three-word combinations if still struggling.
 * Follows Dirac's refill behavior exactly.
 */
export function refill(
  usedWords: Set<string>,
  pool: string[],
  dict?: string[],
): void {
  const dictionary = dict ?? loadDictionary()
  const dictLen = dictionary.length
  const newWords: string[] = []

  // Try to find 10,000 unique two-word combinations
  let attempts = 0
  while (newWords.length < 10_000 && attempts < 50_000) {
    const w1 = dictionary[Math.floor(Math.random() * dictLen)]
    const w2 = dictionary[Math.floor(Math.random() * dictLen)]
    const word = `${w1}${w2}`
    if (!usedWords.has(word)) {
      newWords.push(word)
    }
    attempts++
  }

  // Extreme fallback: three-word combinations
  if (newWords.length < 100) {
    for (let i = 0; i < 100; i++) {
      const w1 = dictionary[Math.floor(Math.random() * dictLen)]
      const w2 = dictionary[Math.floor(Math.random() * dictLen)]
      const w3 = dictionary[Math.floor(Math.random() * dictLen)]
      const word = `${w1}${w2}${w3}`
      if (!usedWords.has(word)) {
        newWords.push(word)
      }
    }
  }

  // Shuffle the new batch and add to pool
  shuffleInPlace(newWords)
  pool.push(...newWords)
}

/**
 * Gets a unique word from the pool that isn't in usedWords.
 * Refills the pool automatically when it's empty.
 */
export function getUniqueWord(
  usedWords: Set<string>,
  pool: string[],
  dict?: string[],
): string {
  while (true) {
    if (pool.length === 0) {
      refill(usedWords, pool, dict)
    }

    const word = pool.pop()!
    if (!usedWords.has(word)) {
      return word
    }
    // Collision: word was in usedWords but not removed from pool.
    // Just pop the next one.
  }
}
