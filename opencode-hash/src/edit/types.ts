/**
 * Edit type definitions for the hash-anchored editing protocol.
 * Ported from Dirac's src/core/task/tools/handlers/edit-file/types.ts.
 */

export type EditType = "replace" | "insert_after" | "insert_before"

export interface Edit {
  anchor: string
  end_anchor?: string
  edit_type: EditType
  text: string
}

export interface FileEdit {
  path: string
  edits: Edit[]
}

export interface ResolvedEdit {
  lineIdx: number
  endIdx: number
  edit: Edit
}

export interface FailedEdit {
  edit: Edit
  error: string
}

export interface AppliedEdit {
  startIdx: number
  endIdx: number
  originalStartIdx: number
  originalEndIdx: number
  edit: Edit
  linesAdded: number
  linesDeleted: number
}

/** Plugin options for GPT policy and strict mode */
export type GptPatchPolicy = "hash" | "patch" | "both"

export interface PluginOptions {
  gptPatchPolicy?: GptPatchPolicy
  gptModelPattern?: string
  strictFileEdits?: boolean
}
