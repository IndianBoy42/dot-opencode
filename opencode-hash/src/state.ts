/**
 * AnchorStateManager — tracks per-session, per-file anchor state with
 * FNV-1a hashing and Myers diff reconciliation.
 *
 * Ported from Dirac's src/utils/AnchorStateManager.ts but adapted for
 * the external OpenCode plugin environment:
 * - Instance-based (not static) so each plugin instance has its own state.
 * - Dictionary is injected rather than loaded from __dirname.
 * - Session ID maps to OpenCode's sessionID from tool context.
 */

import * as diff from "diff"
import { computeHashes } from "./line-hashing"
import { loadDictionary, shuffleInPlace, getUniqueWord } from "./anchors"

export interface TrackedDocument {
  hashes: Uint32Array
  anchors: string[]
  usedWords: Set<string>
  availablePool: string[]
}

const MAX_TRACKED_LINES = 50_000
const MAX_TRACKED_FILES = 1024
const MAX_TRACKED_TASKS = 50

export class AnchorStateManager {
  private storage = new Map<string, Map<string, TrackedDocument>>()
  private dictionary: string[]

  constructor(dictionary?: string[]) {
    this.dictionary = dictionary ?? loadDictionary()
  }

  /**
   * Reconciles the current file content with saved state using Myers Diff.
   * Unchanged lines keep their exact word anchors. New lines get new words.
   * Deleted line anchors are never reused within the same file.
   *
   * @returns The array of anchor words (one per line), aligned with currentLines.
   */
  reconcile(
    absolutePath: string,
    currentLines: string[],
    taskId?: string,
  ): string[] {
    // Safeguard for massive files — return non-editable fallback markers
    if (currentLines.length > MAX_TRACKED_LINES) {
      return currentLines.map((_, i) => `L${i + 1}`)
    }

    const state = this.getTaskState(taskId)
    const currentHashes = computeHashes(currentLines)
    let tracked = state.get(absolutePath)

    // Fast path: if hashes are identical, nothing changed
    if (tracked && tracked.hashes.length === currentHashes.length) {
      let identical = true
      for (let i = 0; i < currentHashes.length; i++) {
        if (tracked.hashes[i] !== currentHashes[i]) {
          identical = false
          break
        }
      }
      if (identical) {
        this.updateState(absolutePath, tracked, taskId)
        return tracked.anchors
      }
    }

    // First time seeing this file? Assign unique random words to every line.
    if (!tracked) {
      const usedWords = new Set<string>()
      const pool = shuffleInPlace([...this.dictionary])

      const anchors = currentLines.map(() => {
        const w = getUniqueWord(usedWords, pool, this.dictionary)
        usedWords.add(w)
        return w
      })

      tracked = { hashes: currentHashes, anchors, usedWords, availablePool: pool }
      this.updateState(absolutePath, tracked, taskId)
      return anchors
    }

    // We have history! Run Myers Diff on hashes (integers) instead of strings.
    const changes = diff.diffArrays(
      Array.from(tracked.hashes),
      Array.from(currentHashes),
    )

    const newAnchors: string[] = []
    const newUsedWords = new Set<string>(tracked.usedWords)
    const pool = tracked.availablePool

    // If pool was lost (e.g. from an older version of state), reinitialize it
    if (pool.length === 0 && newUsedWords.size < this.dictionary.length) {
      for (const word of this.dictionary) {
        if (!newUsedWords.has(word)) {
          pool.push(word)
        }
      }
      shuffleInPlace(pool)
    }

    let oldIdx = 0

    for (const change of changes) {
      if (change.added) {
        // New lines get fresh anchor words
        for (let i = 0; i < change.count!; i++) {
          const word = getUniqueWord(newUsedWords, pool, this.dictionary)
          newAnchors.push(word)
          newUsedWords.add(word)
        }
      } else if (change.removed) {
        // Deleted lines: advance old index, do NOT return anchors to the pool
        oldIdx += change.count!
      } else {
        // Unchanged lines: carry over the exact same anchor word
        for (let i = 0; i < change.count!; i++) {
          const preservedWord = tracked.anchors[oldIdx]
          newAnchors.push(preservedWord)
          newUsedWords.add(preservedWord)
          oldIdx++
        }
      }
    }

    // Update the state cache
    tracked = {
      hashes: currentHashes,
      anchors: newAnchors,
      usedWords: newUsedWords,
      availablePool: pool,
    }
    this.updateState(absolutePath, tracked, taskId)
    return newAnchors
  }

  /**
   * Returns true if the file is currently being tracked.
   */
  isTracking(absolutePath: string, taskId?: string): boolean {
    return this.getTaskState(taskId).has(absolutePath)
  }

  /**
   * Gets current anchors for a file if it's being tracked, otherwise null.
   */
  getAnchors(absolutePath: string, taskId?: string): string[] | null {
    return this.getTaskState(taskId).get(absolutePath)?.anchors ?? null
  }

  /**
   * Clear state for a specific file (useful for cleanup or file deletion).
   */
  clearFile(absolutePath: string, taskId?: string): void {
    this.getTaskState(taskId).delete(absolutePath)
  }

  /**
   * Resets all anchors for a specific task or all tasks.
   */
  reset(taskId?: string): void {
    if (taskId) {
      this.storage.delete(taskId)
    } else {
      this.storage.clear()
    }
  }

  private getTaskState(taskId?: string): Map<string, TrackedDocument> {
    const key = taskId ?? "default"
    let state = this.storage.get(key)
    if (!state) {
      state = new Map<string, TrackedDocument>()
      this.storage.set(key, state)

      // Implement LRU for tasks
      if (this.storage.size > MAX_TRACKED_TASKS) {
        const oldestKey = this.storage.keys().next().value
        if (oldestKey !== undefined) {
          this.storage.delete(oldestKey)
        }
      }
    } else {
      // Refresh LRU position for existing task
      this.storage.delete(key)
      this.storage.set(key, state)
    }
    return state
  }

  private updateState(
    absolutePath: string,
    document: TrackedDocument,
    taskId?: string,
  ): void {
    const state = this.getTaskState(taskId)
    // Implement LRU by deleting and re-inserting
    state.delete(absolutePath)
    state.set(absolutePath, document)

    // Evict oldest if limit exceeded
    if (state.size > MAX_TRACKED_FILES) {
      const oldestKey = state.keys().next().value
      if (oldestKey !== undefined) {
        state.delete(oldestKey)
      }
    }
  }
}
