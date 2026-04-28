# Plan: Dirac-Faithful Hash-Anchored Editing as an External OpenCode Plugin

This keeps the implementation as a completely external OpenCode plugin, but intentionally follows Dirac's proven model as closely as OpenCode's plugin surface allows. The goal is not to preserve the old OpenCode search/replace editing mental model; the goal is to make the model think in Dirac's `ANCHOR§CONTENT` protocol while keeping OpenCode's familiar `read`/`edit`/`write` tool names where possible.

## Source of Truth

This plan is based on:

- Dirac blog: <https://dirac.run/posts/hash-anchors-myers-diff-single-token>
- Dirac reference files:
  - `src/utils/AnchorStateManager.ts`
  - `src/utils/.hash_anchors`
  - `src/utils/line-hashing.ts`
  - `src/shared/utils/line-hashing.ts`
  - `src/core/prompts/system-prompt/tools/read_file.ts`
  - `src/core/prompts/system-prompt/tools/edit_file.ts`
  - `src/core/prompts/system-prompt/sections/editing-files.ts`
  - `src/core/task/tools/handlers/edit-file/EditExecutor.ts`
  - `src/core/task/tools/handlers/edit-file/BatchProcessor.ts`
  - `src/core/task/tools/handlers/edit-file/EditFormatter.ts`

The implementation should copy behavior, names, validation rules, and prompt language from these files where possible. Divergence from Dirac must be explicit and justified.

## Non-Goals and Intentional Divergences

1. **Do not implement this as an additional parallel editing path.** Dirac's anchored tools are its normal file editing surface, not an optional search/replace add-on. In OpenCode, the plugin should replace the model-facing behavior of the existing `read`/`edit` tools where the external plugin API permits it.
2. **Do not preserve OpenCode line-number read output as the model-facing protocol.** The Dirac protocol is `ANCHOR§CONTENT`, without `1: ` prefixes. Disrupting the old mental model is intentional.
3. **Do not use word-only anchors in edit calls.** Dirac requires the full anchored line (`AnchorWord§exact line content`) so validation can prove the model is editing the line it saw.
4. **Do not return the full file after every edit unless the changed diff is so large that it is cheaper or clearer.** Dirac returns anchored diff/context output and falls back to full-file output only for extensive changes.
5. **Do not re-use anchors that were deleted.** Dirac keeps a `usedWords` set so anchors are stable and non-reused within a task/file lifetime.

## OpenCode Plugin Strategy

OpenCode external plugins can transform built-in tool definitions and executions with hooks, register custom tools via the `tool` hook (`@opencode-ai/plugin` exposes `tool(...)` definitions), and transform system prompts via `experimental.chat.system.transform` (`packages/plugin/src/index.ts`). OpenCode's built-in tool registry also conditionally exposes `apply_patch` instead of `edit`/`write` for some GPT models, so relying only on built-in `edit` hooks has a model-compatibility caveat.

Therefore this plugin should:

1. Hook the existing `read` tool so file reads return Dirac `ANCHOR§CONTENT` lines instead of OpenCode's line-numbered content.
2. Prefer hooking the existing model-facing `edit` tool and translating anchored ranges into unique expanded `oldString`/`newString` calls so OpenCode's native permission UI, formatter, LSP, diagnostics, and metadata are preserved. Use a custom shadowing `edit` only if evals show native search/replace remains the bottleneck.
3. Keep the existing `write` tool for complete overwrites/new files; hook it after execution to reconcile anchors and update its description/prompt role.
4. Transform the system prompt so models think of `read`/`edit`/`write` as the Dirac-style tools. Avoid exposing extra `read_file`/`edit_file`/`write_to_file` aliases unless OpenCode's model-specific tool filtering forces an alias for compatibility.
5. Keep hooks for passive reconciliation after `write`, `apply_patch`, `multiedit`, legacy/native `edit` fallbacks, and external file watcher events, because other tools/plugins/users can still modify files.

## Replacement Strategy Tradeoffs

There are two plausible ways to make OpenCode's `edit` behave like Dirac's anchored `edit_file`.

### Option A: custom plugin tool that shadows `edit` (upgrade path)

Register a plugin tool with id `edit`. OpenCode currently appends custom tools after built-ins and then creates the final provider tool map by id, so a custom `edit` can shadow the built-in `edit` for models where a tool named `edit` is allowed.

Pros:

- Most faithful to Dirac: the model sees a real batched anchored schema with `files[].edits[]`, `edit_type`, `anchor`, `end_anchor`, and `text`.
- No search/replace uniqueness constraint. The executor can apply by resolved line index, so identical code blocks elsewhere do not cause false failures.
- Supports multi-file and multi-edit batching in one call, like Dirac.
- Clean implementation boundary: validation, bottom-to-top application, formatting, and reconciliation all live in the plugin.
- Avoids fragile Zod-schema mutation of the native `edit` tool.

Cons:

- It relies on current OpenCode tool ordering/precedence. If custom tools stop overriding built-in ids, this needs a fallback.
- OpenCode's current registry filters out any tool with id `edit` for some GPT models when `apply_patch` is preferred, so this shadowing path is not enough for GPT-specific hash mode.
- The plugin must recreate pieces native `edit` already does: permission diff metadata, line-ending preservation, diagnostics/formatting behavior, and result formatting.
- Other plugins that expect native `edit` semantics may be surprised when `edit` no longer means `oldString`/`newString`.

### Option B: hook native `edit` with `tool.definition` + `tool.execute.before` (recommended MVP)

Change the model-facing native `edit` schema/description to accept anchor parameters, then convert anchor calls to native `oldString`/`newString` in `tool.execute.before` before OpenCode's native tool validation runs.

Pros:

- Keeps the existing native tool execution path, permission UI, LSP touch, formatter, diagnostics, and metadata.
- Keeps a single tool id with no shadowing dependency.
- Smaller MVP if the first target is single-file, single-range anchored replacement.
- Better compatibility with plugins that observe native `edit` results.

Cons / limitations:

- Not fully Dirac-faithful internally. Native `edit` is still fundamentally search/replace, so the generated `oldString` must be expanded until it is unique. Anchors identify a line range, but native replacement still searches by content.
- Native `edit` cannot naturally express Dirac's `files[].edits[]` multi-file batched schema in one call. A `before` hook can mutate args for the current tool call; it cannot fan one model tool call out into multiple native edits with one approval/result lifecycle. This is acceptable because OpenCode already supports parallel arbitrary tool calls.
- `insert_before`/`insert_after` become awkward transformations rather than first-class operations.
- The model-facing schema and the runtime validation schema can diverge: `tool.definition` changes what is sent to the model, while native execution still validates the original parameters after `tool.execute.before` mutates args.
- It does not solve GPT mode if OpenCode filters native `edit` out in favor of `apply_patch`.

Recommendation:

- Default to **Option B** for the first external-plugin implementation unless/until duplicate-range failures show up in evals. Reusing native `edit` preserves OpenCode's permission UI, formatting, LSP touch, diagnostics, metadata, and future core improvements.
- Keep **Option A** as the fidelity/performance upgrade path when we are willing to reimplement or expose native edit services to plugins. It is closest to Dirac's standalone implementation, but costs more engineering in OpenCode.
- If OpenCode adds a first-class tool visibility/override hook, use it instead of relying on custom id shadowing.

### Making hook-based `oldString` conversion robust

The main downside of Option B is that native `edit` ultimately calls `replace(content, oldString, newString, replaceAll=false)`, which refuses ambiguous replacements when `oldString` appears more than once. Anchors resolve a precise range, but native search/replace only sees text. The mitigation is to generate the **smallest unique expanded range** around the anchored range:

1. Resolve `anchor` and `end_anchor` against the current file and validate full-line content.
2. Start with `startIdx..endIdx` as the replacement target.
3. Expand outward symmetrically with unchanged context lines before/after until `oldString = lines[expandedStart..expandedEnd].join(lineEnding)` occurs exactly once in the full file.
4. Build `newString = beforeContext + replacementLines + afterContext`, preserving the same context lines included in `oldString`.
5. Pass the expanded `oldString`/`newString` to native `edit`.
6. If the whole file is needed for uniqueness, fall back to native `write` semantics for that file after asking permission with the full diff, or fail with a diagnostic explaining that the anchored range is text-ambiguous.

This is robust for all cases where some surrounding context makes the selected occurrence unique. The only irreducible failure is a file containing two or more identical expanded contexts all the way to file boundaries, which means the whole file text is duplicated. In that case a search/replace backend cannot uniquely target one copy without a core range-based edit API. The practical next-step core improvement would be a native `editRange(filePath, startLine, endLine, replacement)` service/tool path that reuses permission/format/LSP/metadata but bypasses textual search.

Because OpenCode already supports arbitrary parallel tool calls, losing Dirac's multi-file single-call batching in the hook-based MVP is acceptable. The important properties are anchored addressing, full-line validation, stable reconciliation, and preserving OpenCode-native edit side effects.

## GPT-Specific `apply_patch` Policy

There is public OpenAI documentation for GPT-5.1-style `apply_patch` workflows, and Codex/OpenAI tooling strongly documents patch-based editing. There is not currently equivalent public evidence that GPT models have been evaluated with Dirac-style hash-anchored editing. Therefore GPT models should get an explicit policy instead of inheriting the non-GPT default.

Add plugin config:

```ts
type GptPatchPolicy = "hash" | "patch" | "both"

type PluginOptions = {
  gptPatchPolicy?: GptPatchPolicy
  gptModelPattern?: string // default follows OpenCode's GPT apply_patch heuristic
  strictFileEdits?: boolean
}
```

Default recommendation: `gptPatchPolicy: "patch"` until local evals prove hash editing is better for the GPT models in use. Non-GPT models should default to hash editing.

### `gptPatchPolicy: "hash"` — full hash editing

Goal: GPT sees anchored `read`/`edit`/`write` and does not see `apply_patch`.

- Hook `read` to return anchors.
- Expose anchored `edit` under the `edit` name.
- Hide or disable `apply_patch`.
- Do **not** repurpose `apply_patch` as an anchored-edit alias; that risks fighting GPT's patch-tool prior.

External-plugin limitation: current OpenCode filtering removes tools named `edit`/`write` for some GPT models and exposes `apply_patch` instead. A fully clean `hash` mode therefore likely needs one small OpenCode core capability, such as a plugin hook to force tool visibility or hide built-in tools before model tool selection. External-only fallbacks are possible but less ideal:

1. expose an `edit_file`/`hash_edit` alias and shadow `apply_patch` with a disabled/erroring tool; or
2. shadow `apply_patch` with instructions that tell the model to use anchored edit, which is intentionally **not recommended** because it aliases against training.

The plan should treat clean GPT hash mode as blocked on tool-visibility support unless we accept the explicit alias fallback.

### `gptPatchPolicy: "patch"` — full apply_patch

Goal: GPT uses the native patch workflow.

- Do not inject anchors into `read` for GPT turns; patch diffs should be based on real file content, not `Anchor§`-prefixed context.
- Do not expose/shadow anchored `edit` for GPT.
- Keep native `apply_patch` and its prompt/tool description.
- Still reconcile tracked files after `apply_patch` if there is existing anchor state from earlier non-GPT/hash turns, so switching models later is safe.

This mode is the least risky for GPT if apply_patch conditioning is strong.

### `gptPatchPolicy: "both"` — let GPT choose

Goal: GPT can use either anchored edit or apply_patch, and reconciliation keeps state coherent either way.

- Expose anchored edit and native `apply_patch` together.
- Reconcile after either edit path.
- Prompt clearly explains: use anchored `edit` for large replacements/deletions where output-token savings matter; use `apply_patch` when it is more natural or when patch context is small.

Tradeoff: this is experimentally useful but potentially confusing. Anchored `read` output helps anchored `edit` but can hurt `apply_patch` if the model includes `Anchor§` prefixes in patch hunks. The prompt must say that `apply_patch` patches target the real file and must omit anchors. If evals show GPT patch calls fail because anchors contaminate patch context, prefer `patch` mode or add a separate alias/format for unanchored reads in `both` mode.

## Model-Facing Protocol

### Read Output

Every file line returned by `read` after plugin processing is formatted as:

```text
AnchorWord§verbatim line content
```

Examples:

```text
Moderator§def complex_payment_processor(transaction_data):
Qualifier§    logger.info("Starting processing")
Ripple§    logger.info("Payment successful")
Corona§    return {"status": "success"}
```

Blank lines are represented as:

```text
AnchorWord§
```

There are no OpenCode line-number prefixes in the model-facing `read` content after the plugin hook runs.

### Edit Tool Parameters

The plugin replaces/shadows the model-facing `edit` tool with Dirac-compatible parameters:

```ts
import z from "zod"

tool({
  description: EDIT_FILE_DESCRIPTION,
  args: {
    files: z.array(z.object({
      path: z.string().describe("Path relative to the current working directory, or absolute path."),
      edits: z.array(z.object({
        edit_type: z.enum(["replace", "insert_after", "insert_before"]),
        anchor: z.string().regex(/^[A-Za-z]+§[^\r\n]*$/),
        end_anchor: z.string().regex(/^[A-Za-z]+§[^\r\n]*$/).optional(),
        text: z.string(),
      })),
    })),
  },
  execute,
})
```

In actual OpenCode plugin code, either import `z` directly or use `tool.schema` from `@opencode-ai/plugin`; custom tool `args` are a Zod raw shape, not JSON Schema. If OpenCode changes tool precedence and a plugin tool cannot shadow built-in `edit`, fall back to `tool.definition`/`tool.execute.before` hooks for `edit` plus an `edit_file` alias only as a compatibility escape hatch.

Semantics:

- `edit_type` is required in v1 to match Dirac's current tool schema, even though Dirac's description calls `replace` the default.
- `replace`: replace the inclusive range from `anchor` through `end_anchor`. `end_anchor` is required. For a single-line replace or delete, `anchor` and `end_anchor` are the same full anchored line.
- `insert_after`: insert `text` immediately after `anchor`; `end_anchor` is ignored and should be absent.
- `insert_before`: insert `text` immediately before `anchor`; `end_anchor` is ignored and should be absent.
- `text` is raw final file content only. It must never contain anchors or the `§` delimiter. The runtime should defensively strip accidental anchors using Dirac's `stripHashes` regex before applying.
- Multiple non-overlapping edits in one file and multiple files in one call are expected and should be encouraged.

### Write Tool Parameters

Use OpenCode's existing `write` tool for new files or complete overwrites:

```ts
tool({
  description: "Write a complete file. Use only for new files or complete overwrites.",
  args: {
    path: z.string(),
    content: z.string(),
  },
  execute,
})
```

`write_to_file` in Dirac is semantically the same as OpenCode's existing `write`: it writes the complete file content and is appropriate for new files or full overwrites, not targeted edits. The plan should not add a second write-like tool unless aliasing is needed for prompt compatibility. Instead, augment `write`'s description/system role and reconcile anchors after successful writes.

As above, the `args` object is a Zod raw shape.

### Read Tool Parameters

Use OpenCode's existing `read` tool name and hook its output:

```ts
tool({
  description: "Reads a file and returns hash-anchored lines for edit.",
  args: {
    filePath: z.string(),
    offset: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).optional(),
  },
  execute,
})
```

The native OpenCode `read` schema already uses `filePath`, `offset`, and `limit`. Keep those names to avoid extra tool churn. If an alias is ever added for Dirac prompt parity, map Dirac's `paths`/`start_line`/`end_line` onto OpenCode's `read` internally.

Behavior:

- Resolve relative paths against `ToolContext.directory`; use `ToolContext.worktree` for display paths.
- Keep single-file `read` semantics for minimal OpenCode divergence. Multi-file reads can be a future alias/extension, but are not required for the anchored editing protocol.
- Save/normalize dirty files is not available to an external plugin, so read from disk and document that external editor unsaved buffers are outside plugin control.
- Binary/media/PDF behavior can initially be simpler than Dirac: skip unsupported binary files with a clear error. Text-only is sufficient for v1.
- For `offset`/`limit`, reconcile against the **full current file**, then return only the requested range so anchors remain globally stable.

## System Prompt Transformation

Use `experimental.chat.system.transform` to append a strong Dirac-style file editing section. It must be idempotent via a marker.

The prompt should:

1. Define `ANCHOR§CONTENT` as the only normal editable source protocol.
2. Tell the model to use `read` before `edit` unless it already has fresh anchors from a just-returned edit result.
3. Tell the model that `anchor` and `end_anchor` must be the **entire line exactly as shown**, including the anchor word, delimiter, and content.
4. Tell the model never to include anchors in `text`.
5. Emphasize indentation responsibility and balanced braces/blocks.
6. Require batching all non-overlapping edits into one `edit` call.
7. State that `apply_patch` and any old search/replace-style editing descriptions are legacy fallbacks and should not be used for normal code edits when anchored `read`/`edit` are available.
8. Include examples that mirror Dirac's `editing-files.ts`, including multi-file batched edits and delete/insert examples.

Suggested prompt skeleton:

```md
<!-- dirac-hash-anchor-editing -->
## EDITING FILES INSTRUCTIONS

Use these file editing tools for source changes:
1. `read` — reads files and returns anchored lines.
2. `edit` — targeted anchored edits; default for existing files.
3. `write` — new files or complete overwrites only.

Legacy `apply_patch` or search/replace-style edit instructions may appear for compatibility. Do not use them for normal code editing when anchored `read`/`edit` are available.

### LINE-HASH PROTOCOL
Every editable line returned by read tools follows: ANCHOR§CONTENT.
...
```

For best results, port the wording from Dirac's `src/core/prompts/system-prompt/sections/editing-files.ts` but map Dirac's `read_file`/`edit_file`/`write_to_file` wording onto OpenCode's existing `read`/`edit`/`write` names.

## Core State and Reconciliation

### Data Structures

Use Dirac's state shape almost exactly:

```ts
type TrackedDocument = {
  hashes: Uint32Array
  anchors: string[]
  usedWords: Set<string>
  availablePool: string[]
}

type TaskState = Map<string, TrackedDocument> // absolute path -> document
```

Manager constants:

```ts
const MAX_TRACKED_TASKS = 50
const MAX_TRACKED_FILES = 1024
const MAX_TRACKED_LINES = 50_000
```

State is keyed by `sessionID` from OpenCode's tool context/hook input. This maps to Dirac's task ID.

### Anchor Dictionary

Ship Dirac's `src/utils/.hash_anchors` as `src/hash_anchors.txt` or `assets/hash_anchors.txt`.

Dirac's current implementation starts with the dictionary as a single-word pool and then refills with random concatenated two-word combinations when the pool is exhausted. The plan should follow that behavior:

- Initial file assignment shuffles the dictionary and uses available dictionary words.
- `usedWords` is per tracked file and prevents re-use forever within that tracked document.
- When the pool is empty, generate up to 10,000 random two-word combinations from the same dictionary.
- If that fails to produce enough unique values, use three-word combinations as an extreme fallback.
- Anchors must match `/^[A-Z][a-zA-Z]*$/` before the delimiter.

This is slightly different from the blog's simplified "~1,700 single-token anchors" framing, but it matches the live Dirac source. It also avoids hard failure on large files.

### FNV-1a Line Hashing

Use Dirac's FNV-1a 32-bit line hashing exactly:

```ts
function computeHashes(lines: string[]) {
  const hashes = new Uint32Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    let h = 2166136261
    for (let j = 0; j < lines[i].length; j++) {
      h = Math.imul(h ^ lines[i].charCodeAt(j), 16777619)
    }
    hashes[i] = h >>> 0
  }
  return hashes
}
```

### Myers Diff Reconciliation

Use the `diff` package's `diffArrays(Array.from(oldHashes), Array.from(newHashes))`, exactly like Dirac.

Algorithm:

1. If file has more than `MAX_TRACKED_LINES`, do what Dirac currently does internally (`L1`, `L2`, ... fallback anchors) only as a state-manager safeguard, but do not present those lines as normally editable through `edit` because `L1` does not match the model-facing `/^[A-Z][a-zA-Z]*$/` anchor validator. Return a clear "file too large for anchored editing" message and require a range read or non-anchored bulk strategy.
2. Compute current hashes for all file lines.
3. If the tracked hashes are identical, return existing anchors and refresh LRU.
4. If first time seeing the file, assign anchors from the shuffled dictionary.
5. Otherwise run Myers diff on old/new integer hash arrays.
6. For added lines: allocate fresh unique anchors.
7. For removed lines: advance old index only; do not return anchors to the pool.
8. For unchanged lines: carry over the exact old anchor.
9. Store `{ hashes, anchors, usedWords, availablePool }` and refresh file LRU.

## Edit Validation and Application

Port Dirac's `EditExecutor` behavior.

### Anchor Parsing

```ts
const ANCHOR_DELIMITER = "§"

function splitAnchor(rawAnchor: string) {
  const delimiterIndex = rawAnchor.indexOf(ANCHOR_DELIMITER)
  if (delimiterIndex === -1) return { anchor: rawAnchor.trim(), content: "" }
  return {
    anchor: rawAnchor.substring(0, delimiterIndex).trim(),
    content: rawAnchor.substring(delimiterIndex + ANCHOR_DELIMITER.length),
  }
}
```

### Per-Anchor Validation

For each `anchor` and required `end_anchor`:

1. It must be present.
2. The anchor word must match `/^[A-Z][a-zA-Z]*$/`.
3. The anchor word must exist in the current reconciled anchor array for that file.
4. The provided content must not contain `\r` or `\n`.
5. The provided content must equal the current file line exactly.

Error messages should tell the model whether the anchor is missing/malformed, not found, has newline content, or has content mismatch. For mismatch, include expected and provided content, as Dirac does.

### Range Validation

- For `replace`, `end_anchor` is required.
- `end_anchor` must resolve to the same or a later line than `anchor`.
- Multiple anchored edits in one native `edit` call are optional for the hook-based MVP. If supported, they must not overlap and should be converted into one combined expanded `oldString`/`newString` range. Otherwise, rely on OpenCode's ability to issue multiple tool calls in parallel/sequentially.
- For `insert_before`/`insert_after`, `end_anchor` must be ignored if provided, but the tool description should say not to provide it.

### Applying Edits

Follow Dirac's bottom-to-top application:

1. Resolve all edits against the same pre-edit file snapshot and anchor map.
2. Sort resolved edits descending by `lineIdx`.
3. Strip accidental anchors from `text` with Dirac's regex:
   ```ts
   new RegExp(`\\b[A-Z][a-zA-Z]*?${escapeRegExp("§")}`, "g")
   ```
4. Split non-empty text with `/\r?\n/`; empty text becomes `[]` and deletes the range for `replace`.
5. Apply `Array.splice`:
   - `insert_after`: index `lineIdx + 1`, remove `0`.
   - `insert_before`: index `lineIdx`, remove `0`.
   - `replace`: index `lineIdx`, remove `endIdx - lineIdx + 1`.
6. Join final lines with `\n`. Preserve line-ending style as an implementation improvement: detect `\r\n` in original file and write back with that line ending.
7. Request edit permission with a generated unified diff before writing, using `ToolContext.ask({ permission: "edit", patterns, metadata: { filepath, diff } })`.
8. Write file with `Bun.write` or Node fs. Use Bun APIs where convenient.
9. Reconcile again after writing and after any formatter/user modification visible on disk.

### Partial Failure Policy

Dirac skips failed edits when at least one edit resolves. To minimize divergence, v1 should do the same by default: apply resolved non-overlapping edits and include every failed edit diagnostic in the result. Add a plugin option `strictFileEdits: true` for users who prefer all-or-nothing per file. Regardless of mode, do not apply overlapping edits.

## Result Formatting

Port Dirac's `EditFormatter` structure.

After a successful edit, the tool response must include:

```text
Applied N edit(s) successfully (+A, -D lines). NOTE the UPDATED anchors below.

<anchored diff/context blocks>
```

For each applied edit:

- Include up to 3 unchanged anchored context lines before and after.
- Prefix removed anchored lines with `-`.
- Prefix new anchored lines with `+`.
- Prefix unchanged/context lines with a space.
- Use the **new anchors** for final lines and the old anchors for removed lines.
- If the total anchored diff output is more than 70% of the final file length, return the full updated file content with anchors instead, matching Dirac's `useFullFile` heuristic.
- Include diagnostics from OpenCode metadata if available; external plugins cannot directly query LSP unless using the SDK, so v1 may omit diagnostics or include only write/format errors.
- If editor/formatter changes are detected by comparing intended final content to actual disk content after write, mention that and provide updated anchors from the actual content.

For failed validation:

```text
Edit (anchor: "...", end_anchor: "...") failed. Diagnostics: ...
```

## Hook Integration

### Required Plugin Exports

Package entrypoint should export a server plugin:

```ts
import { tool } from "@opencode-ai/plugin"

export default {
  id: "dirac-hash-anchors",
  server: async (input, options) => {
    const state = new AnchorStateManager(loadDictionary())
    return {
      tool: {
        // Shadows the built-in model-facing edit with Dirac's anchored batch schema.
        edit: createAnchoredEditTool(state, input, options),
      },
      "tool.definition": async (hookInput, output) => {
        augmentReadEditWriteDefinitions(hookInput, output)
      },
      "tool.execute.before": async (hookInput, output) => {
        maybeBlockOrRouteApplyPatchForGptPolicy(state, hookInput, output, options)
      },
      "tool.execute.after": async (hookInput, output) => {
        if (hookInput.tool === "read") injectAnchorsIntoReadOutput(state, hookInput, output)
        reconcileAfterWritesOrLegacyEdits(state, hookInput, output)
      },
      "experimental.chat.system.transform": async (_input, output) => {
        if (output.system.some((item) => item.includes("<!-- dirac-hash-anchor-editing -->"))) return
        output.system.push(buildEditingFilesInstructions())
      },
      event: async ({ event }) => {
        reconcileOrInvalidateOnFileWatcherEvent(state, event)
      },
    }
  },
}
```

### Passive Reconciliation Hooks

Even though the model should use anchored `read`/`edit`, the plugin should watch other write paths:

- `tool.execute.after` for `read`:
  - Parse OpenCode's native read output, reconcile the full file from disk, and replace the `<content>` block with `ANCHOR§CONTENT` lines for the requested range.
- `tool.definition` and system prompt transforms:
  - Apply the configured GPT policy. In `patch` mode, keep native `apply_patch` wording and avoid hash-edit instructions for GPT. In `hash` mode, prefer anchored `read`/`edit` and suppress patch instructions as far as the plugin API permits. In `both` mode, describe both and warn that patches must omit anchors.
- `tool.execute.before` for `apply_patch`:
  - In `hash` mode, fail early with a clear message if `apply_patch` is still visible because OpenCode core could not hide it.
  - In `patch` and `both` modes, pass through unchanged.
- `tool.execute.after` for `write`, `apply_patch`, `multiedit`, and any legacy/native `edit` execution that still occurs:
  - Use `output.metadata.filepath` for `write` and native `edit` when available.
  - Use `output.metadata.files` for `apply_patch` when available.
  - For `multiedit`, inspect metadata/results if exposed; otherwise reconcile the `args.filePath`.
  - If a tracked file changed, read current content and call `reconcile`.
- `event` for OpenCode bus events:
  - `file.watcher.updated` with `{ file, event }`: if `change`/`add`, reconcile tracked file from disk; if `unlink`, clear state for that file.
  - `session.deleted` or similar if available: reset that session state. OpenCode may not emit `session.end`; do not depend on that exact string.

External plugin event payloads are typed as SDK `Event`; match by `event.type` defensively.

### Optional Message Transformation

`experimental.chat.messages.transform` can strip stale anchors from old messages, but it is optional and should not be part of v1 correctness. Validation plus reconciliation is the correctness layer. Add message cleanup later if stale anchors materially hurt model behavior.

## Package Layout

```text
opencode-dirac-hash-anchors/
├── package.json
├── tsconfig.json
├── README.md
├── src/
│   ├── index.ts                 # plugin entrypoint
│   ├── anchors.ts               # dictionary load/refill/unique word pool
│   ├── hash_anchors.txt         # copied from Dirac src/utils/.hash_anchors
│   ├── state.ts                 # AnchorStateManager
│   ├── line-hashing.ts          # delimiter, splitAnchor, stripHashes, formatLineWithHash
│   ├── path.ts                  # cwd/worktree path resolution helpers
│   ├── diff.ts                  # unified diff generation for permission metadata
│   ├── hooks/
│   │   ├── edit-definition.ts   # add anchored parameters to native edit
│   │   ├── edit-before.ts       # validate anchors and expand to unique oldString/newString
│   │   ├── edit-after.ts        # reconcile and append updated anchors
│   │   ├── read-after.ts        # inject anchors into built-in read output
│   │   ├── tool-definition.ts   # rewrite read/edit/write descriptions
│   │   └── reconcile-after.ts   # reconcile after write/apply_patch/legacy edits
│   ├── edit/
│   │   ├── resolver.ts          # resolve anchors to ranges
│   │   ├── expand.ts            # unique oldString/newString expansion
│   │   ├── formatter.ts         # anchored result formatting
│   │   └── types.ts
│   └── prompt.ts                # Dirac-style editing instructions
└── test/
    ├── state.test.ts
    ├── line-hashing.test.ts
    ├── resolver.test.ts
    ├── expand.test.ts
    ├── formatter.test.ts
    └── integration.test.ts
```

### package.json

```json
{
  "name": "opencode-dirac-hash-anchors",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    ".": "./dist/index.js"
  },
  "peerDependencies": {
    "@opencode-ai/plugin": ">=1.0.0"
  },
  "dependencies": {
    "diff": "^7.0.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/bun": "latest",
    "typescript": "latest"
  },
  "scripts": {
    "build": "bun build src/index.ts --outdir dist --target bun --format esm --external @opencode-ai/plugin",
    "test": "bun test",
    "typecheck": "bunx tsc --noEmit"
  }
}
```

If this plugin is developed inside the OpenCode monorepo, run tests/typecheck from the plugin package directory, not the repository root.

## Implementation Phases

### Phase 1: Dirac Core Port

1. Copy `hash_anchors.txt` from Dirac.
2. Implement `line-hashing.ts`: `ANCHOR_DELIMITER`, `splitAnchor`, `formatLineWithHash`, `stripHashes`, `extractId`.
3. Implement `AnchorStateManager` with FNV-1a, LRU task/file state, dictionary shuffle/refill, and Myers `diffArrays` reconciliation.
4. Unit test:
   - first-read assignment,
   - unchanged fast path,
   - insert/delete/replace preserving unchanged anchors,
   - deleted anchors not reused,
   - LRU limits.

### Phase 2: Hook `read`

1. Implement path resolution and text-file reading.
2. In `tool.execute.after` for built-in `read`, reconcile full file then slice requested range.
3. Replace the native `<content>` block's line-numbered body with anchored lines only.
4. Unit/integration test ranges, blank lines, CRLF, empty files, and unsupported binary files.

### Phase 3: Hook `edit`

1. Extend the native `edit` tool definition with anchored parameters while preserving native execution.
2. Implement anchor resolution and diagnostics from Dirac `EditExecutor`.
3. Implement overlap detection for any anchored ranges accepted in one call.
4. Implement unique expanded-range generation for `oldString`/`newString` conversion.
5. In `tool.execute.before`, validate anchors, generate unique expanded `oldString`/`newString`, and remove anchor-only parameters before native validation.
6. Let native `edit` handle permission UI, diff metadata, writes, formatting, LSP touch, diagnostics, and result metadata.
7. Reconcile final disk content and append updated anchors in `tool.execute.after`.
8. Test replace, delete, insert before/after, stale anchors, content mismatch, anchor order errors, duplicate target text requiring context expansion, irreducibly duplicated files, and accidental anchors in `text`.

### Phase 4: `write` and Passive Reconciliation

1. Keep OpenCode's complete write/new-file tool; augment its description and reconcile after execution.
2. Reconcile after built-in `edit`/`write`/`apply_patch`/`multiedit` when a tracked file changes.
3. Handle `file.watcher.updated` events by reconciling or clearing tracked state.
4. Reset session state when a reliable session deletion/end event is observed; otherwise rely on LRU.

### Phase 5: GPT Policy and Tool Visibility

1. Add `gptPatchPolicy` config with `hash`, `patch`, and `both` modes.
2. Detect GPT models using OpenCode's existing model heuristic by default, with an override pattern.
3. For `patch` mode, skip read anchor injection and anchored edit exposure for GPT turns.
4. For `both` mode, expose both edit styles and verify reconciliation after both.
5. For clean `hash` mode, identify whether OpenCode core needs a tool-visibility/hide hook to remove `apply_patch` and retain anchored `edit` for GPT models. If core support is unavailable, document the alias/error fallback explicitly.

### Phase 6: Prompt Alignment and Evaluation

1. Port Dirac's editing-files prompt into `prompt.ts`, mapped to `read`/`edit`/`write` tool names.
2. Add explicit OpenCode legacy-tool deprecation instructions.
3. Run manual sessions with at least Claude, GPT, Gemini-compatible models and verify they choose anchored `read`/`edit` instead of search/replace or patch-style editing.
4. Measure token output for large replace/delete tasks against native OpenCode `edit`/`apply_patch`.
5. Run GPT-specific A/B/C evals for `hash`, `patch`, and `both` before changing the default GPT policy away from `patch`.
6. Validate that repeated edits after top-of-file insertion do not require full re-read.

## Acceptance Criteria

The plugin is implementation-ready when:

1. `read` returns only `Anchor§Content` editable lines, no OpenCode line-number prefixes, after the plugin hook processes file reads.
2. `edit` requires full-line anchors and validates anchor word + content against the current file.
3. Reconciliation uses Myers diff on FNV-1a integer line hashes and preserves unchanged anchors after edits.
4. Batched edits across multiple files work in one `edit` tool call.
5. Post-edit responses include updated anchors for changed/context lines and avoid full-file output except by the 70% heuristic.
6. System prompt instructions are Dirac-aligned and tell the model not to use legacy search/replace or patch-style editing for normal editing.
7. Built-in/external file changes reconcile tracked files or invalidate state safely.
8. GPT models obey the configured `gptPatchPolicy`, or the plugin reports exactly which OpenCode core capability is required for the requested policy.
9. Tests cover stale anchor failures, top-of-file edits followed by later edits, deletes, inserts, CRLF, large files, and anchor pool exhaustion.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---:|---|
| Hook-based edit conversion still hits irreducible duplicate text | Low | Expand context until unique; if the entire file is duplicated, fail clearly or add a small core `editRange` API that reuses native edit side effects. |
| Model still uses `apply_patch` for GPT models | Medium | Prompt says not to; passive reconciliation keeps state safe; consider aliasing anchored edit for GPT-specific tool filtering if shadowing is unavailable. |
| Full-line anchors cost more than word-only anchors | Low | This is intentional Dirac fidelity; validation/capability wins over marginal anchor-call savings. |
| External unsaved editor buffers are invisible | Medium | Document limitation; reconcile from disk; error on mismatches. |
| Formatter changes anchors after write | Medium | Re-read disk after write, reconcile actual content, return updated anchored diff. |
| Very large files exhaust prompt budget | Medium | Range reads; `MAX_TRACKED_LINES`; encourage search/skeleton tools later. |
| Plugin event type names drift | Low | Match defensively, rely on tool after-hooks and LRU as fallback. |

## Future Work

1. Add Dirac-like `get_file_skeleton`, `get_function`, and `search_files` tools that also return `ANCHOR§CONTENT` lines.
2. Add AST-native tools (`replace_symbol`) as a separate plugin or second phase.
3. Add message-transform stale-anchor cleanup after v1 behavior is proven.
4. Add benchmark harness mirroring Dirac's public evaluation tasks.
