import { describe, test, expect } from "bun:test"
import { AnchorStateManager } from "../src/state"

const SMALL_DICT = [
  "Apple", "Banana", "Cherry", "Date", "Elderberry",
  "Fig", "Grape", "Honeydew", "Kiwi", "Lemon",
  "Mango", "Nectarine", "Orange", "Papaya", "Quince",
  "Raspberry", "Strawberry", "Tangerine", "Ugli", "Vanilla",
  "Watermelon", "Xigua", "Yuzu", "Zucchini",
]

describe("AnchorStateManager", () => {
  test("first-read assignment: each line gets a unique anchor word", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines = ["line one", "line two", "line three"]
    const anchors = mgr.reconcile("/test/file.txt", lines)

    expect(anchors.length).toBe(3)
    expect(new Set(anchors).size).toBe(3)
    for (const anchor of anchors) {
      expect(anchor).toMatch(/^[A-Z][a-zA-Z]*$/)
    }
  })

  test("unchanged fast path: same content returns same anchors", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines = ["line one", "line two", "line three"]
    const anchors1 = mgr.reconcile("/test/file.txt", lines)
    const anchors2 = mgr.reconcile("/test/file.txt", lines)

    expect(anchors2).toEqual(anchors1)
  })

  test("insert: new lines get new anchors, existing anchors preserved", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines1 = ["line one", "line two", "line three"]
    const anchors1 = mgr.reconcile("/test/file.txt", lines1)

    const lines2 = ["line one", "new line", "line two", "line three"]
    const anchors2 = mgr.reconcile("/test/file.txt", lines2)

    expect(anchors2.length).toBe(4)
    expect(anchors2[0]).toBe(anchors1[0]) // line one preserved
    expect(anchors2[2]).toBe(anchors1[1]) // line two preserved
    expect(anchors2[3]).toBe(anchors1[2]) // line three preserved
    expect(anchors2[1]).not.toBe(anchors1[0])
    expect(anchors2[1]).not.toBe(anchors1[1])
    expect(anchors2[1]).not.toBe(anchors1[2])
  })

  test("delete: removed line anchors not reused, existing anchors preserved", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines1 = ["line one", "line two", "line three"]
    const anchors1 = mgr.reconcile("/test/file.txt", lines1)

    const lines2 = ["line one", "line three"]
    const anchors2 = mgr.reconcile("/test/file.txt", lines2)

    expect(anchors2.length).toBe(2)
    expect(anchors2[0]).toBe(anchors1[0]) // line one preserved
    expect(anchors2[1]).toBe(anchors1[2]) // line three preserved
  })

  test("replace: unchanged lines outside the replaced range keep their anchors", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines1 = ["line one", "line two", "line three", "line four"]
    const anchors1 = mgr.reconcile("/test/file.txt", lines1)

    const lines2 = ["line one", "replaced", "line three", "line four"]
    const anchors2 = mgr.reconcile("/test/file.txt", lines2)

    expect(anchors2[0]).toBe(anchors1[0]) // line one preserved
    expect(anchors2[2]).toBe(anchors1[2]) // line three preserved
    expect(anchors2[3]).toBe(anchors1[3]) // line four preserved
    expect(anchors2[1]).not.toBe(anchors1[1])
  })

  test("deleted anchors not reused: after a line is removed, a new line at the same position gets a different anchor", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines1 = ["line one", "line two", "line three"]
    const anchors1 = mgr.reconcile("/test/file.txt", lines1)

    // Delete line two
    const lines2 = ["line one", "line three"]
    mgr.reconcile("/test/file.txt", lines2)

    // Insert a new line at the same position
    const lines3 = ["line one", "new line", "line three"]
    const anchors3 = mgr.reconcile("/test/file.txt", lines3)

    expect(anchors3[0]).toBe(anchors1[0]) // line one preserved
    expect(anchors3[2]).toBe(anchors1[2]) // line three preserved
    expect(anchors3[1]).not.toBe(anchors1[1]) // deleted anchor not reused
  })

  test("isTracking returns true for tracked files", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    mgr.reconcile("/test/file.txt", ["line one"])
    expect(mgr.isTracking("/test/file.txt")).toBe(true)
    expect(mgr.isTracking("/test/other.txt")).toBe(false)
  })

  test("getAnchors returns current anchors or null", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const anchors = mgr.reconcile("/test/file.txt", ["line one", "line two"])
    expect(mgr.getAnchors("/test/file.txt")).toEqual(anchors)
    expect(mgr.getAnchors("/test/other.txt")).toBeNull()
  })

  test("clearFile removes tracking for a file", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    mgr.reconcile("/test/file.txt", ["line one"])
    expect(mgr.isTracking("/test/file.txt")).toBe(true)
    mgr.clearFile("/test/file.txt")
    expect(mgr.isTracking("/test/file.txt")).toBe(false)
    expect(mgr.getAnchors("/test/file.txt")).toBeNull()
  })

  test("reset with taskId clears only that task", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    mgr.reconcile("/test/file.txt", ["line one"], "task-a")
    mgr.reconcile("/test/file.txt", ["line one"], "task-b")

    mgr.reset("task-a")
    expect(mgr.isTracking("/test/file.txt", "task-a")).toBe(false)
    expect(mgr.isTracking("/test/file.txt", "task-b")).toBe(true)
  })

  test("reset without taskId clears all tasks", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    mgr.reconcile("/test/file.txt", ["line one"], "task-a")
    mgr.reconcile("/test/file.txt", ["line one"], "task-b")

    mgr.reset()
    expect(mgr.isTracking("/test/file.txt", "task-a")).toBe(false)
    expect(mgr.isTracking("/test/file.txt", "task-b")).toBe(false)
  })

  test("multiple sessions (task IDs) are independent", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const anchorsA = mgr.reconcile("/test/file.txt", ["line one", "line two"], "task-a")
    const anchorsB = mgr.reconcile("/test/file.txt", ["line one", "line two"], "task-b")

    // Same content but different sessions may get different anchors due to shuffling
    expect(anchorsA.length).toBe(2)
    expect(anchorsB.length).toBe(2)

    // Modifying one session doesn't affect the other
    const anchorsA2 = mgr.reconcile("/test/file.txt", ["line one", "modified", "line two"], "task-a")
    const anchorsB2 = mgr.getAnchors("/test/file.txt", "task-b")
    expect(anchorsB2).toEqual(anchorsB)
  })

  test("LRU: MAX_TRACKED_TASKS (50) eviction", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)

    for (let i = 0; i < 55; i++) {
      mgr.reconcile("/test/file.txt", ["line one"], `task-${i}`)
    }

    // Most recent 50 should still exist (task-5 through task-54)
    expect(mgr.isTracking("/test/file.txt", "task-5")).toBe(true)
    expect(mgr.isTracking("/test/file.txt", "task-54")).toBe(true)

    // Querying an evicted task re-creates it and evicts another, so we
    // verify indirectly via the storage size.
    const storage = (mgr as any).storage
    expect(storage.size).toBe(50)
  })

  test("LRU: MAX_TRACKED_FILES (1024) per-task eviction", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)

    for (let i = 0; i < 1050; i++) {
      mgr.reconcile(`/test/file-${i}.txt`, ["line one"])
    }

    // Oldest files should be evicted
    expect(mgr.isTracking("/test/file-0.txt")).toBe(false)
    expect(mgr.isTracking("/test/file-1.txt")).toBe(false)
    expect(mgr.isTracking("/test/file-25.txt")).toBe(false)
    // Most recent 1024 should still exist
    expect(mgr.isTracking("/test/file-26.txt")).toBe(true)
    expect(mgr.isTracking("/test/file-1049.txt")).toBe(true)
  })

  test("files over MAX_TRACKED_LINES (50000) get L1, L2 fallback anchors", () => {
    const mgr = new AnchorStateManager(SMALL_DICT)
    const lines = Array.from({ length: 50001 }, (_, i) => `line ${i}`)
    const anchors = mgr.reconcile("/test/huge.txt", lines)

    expect(anchors.length).toBe(50001)
    for (let i = 0; i < anchors.length; i++) {
      expect(anchors[i]).toBe(`L${i + 1}`)
    }
  })
})
