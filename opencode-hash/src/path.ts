/**
 * Path resolution helpers for the OpenCode plugin environment.
 * Resolves relative paths against ToolContext.directory and generates
 * display paths relative to ToolContext.worktree.
 */

import * as path from "node:path"

export function resolveAbsolutePath(
  filePath: string,
  directory: string,
): string {
  if (path.isAbsolute(filePath)) return filePath
  return path.resolve(directory, filePath)
}

export function displayPath(
  absolutePath: string,
  worktree: string,
): string {
  const rel = path.relative(worktree, absolutePath)
  return rel.startsWith("..") ? absolutePath : rel
}
