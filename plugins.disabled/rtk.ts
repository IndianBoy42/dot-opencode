import type { Plugin } from "@opencode-ai/plugin"

// RTK OpenCode plugin — rewrites commands to use rtk for token savings.
// Requires: rtk >= 0.23.0 in PATH.
//
// Two modes:
//   "silent" (default) — the agent never sees rtk. Commands are rewritten
//   transparently and output is fully restored to the original command.
//   "visible"          — rtk is exposed. The agent is taught about rtk via
//   tool descriptions and system prompts. Output is left as-is.
//
// Improvements over the stock plugin:
// 1. `tool.definition` augments bash/shell descriptions in visible mode.
// 2. `experimental.chat.system.transform` injects rtk instructions in visible mode.
// 3. `tool.execute.before` transparently rewrites commands, with auto-bypass
//    when the same command was recently run (failure or quick retry).
// 4. `tool.execute.after` unwraps output in silent mode so the agent never
//    perceives the rtk wrapper.

type RtkMode = "silent" | "visible"

type RtkPluginOptions = {
  mode?: RtkMode
}

type CallMapping = { original: string; rewritten: string }
const callMap = new Map<string, CallMapping>()

type RunRecord = { timestamp: number; failed: boolean }
const lastRun = new Map<string, Map<string, RunRecord>>()

const FAILED_BYPASS_MS = 60000
const RETRY_BYPASS_MS = 10000
const MAX_PER_SESSION = 50

function cleanOld(sessionID: string) {
  const map = lastRun.get(sessionID)
  if (!map) return
  const now = Date.now()
  for (const [cmd, rec] of map) {
    const limit = rec.failed ? FAILED_BYPASS_MS : RETRY_BYPASS_MS
    if (now - rec.timestamp > limit) map.delete(cmd)
  }
  if (map.size === 0) lastRun.delete(sessionID)
}

function recordRun(sessionID: string, command: string, failed: boolean) {
  let map = lastRun.get(sessionID)
  if (!map) {
    map = new Map()
    lastRun.set(sessionID, map)
  }
  map.set(command, { timestamp: Date.now(), failed })

  if (map.size > MAX_PER_SESSION) {
    const oldest = [...map.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp)[0]
    if (oldest) map.delete(oldest[0])
  }
}

function shouldBypass(sessionID: string, command: string): boolean {
  cleanOld(sessionID)
  const map = lastRun.get(sessionID)
  if (!map) return false
  const rec = map.get(command)
  if (!rec) return false
  const now = Date.now()
  const limit = rec.failed ? FAILED_BYPASS_MS : RETRY_BYPASS_MS
  return now - rec.timestamp < limit
}

const RTK_SYSTEM_MARKER = "[rtk-plugin-instructions]"

function buildRtkSystemInstructions(): string {
  return `${RTK_SYSTEM_MARKER}
RTK (Run Token Kit) is a transparent command proxy that rewrites common CLI commands (cat, ls, grep, git, psql, etc.) into more token-efficient equivalents. It is automatically applied to bash/shell tool calls.

Key points:
- RTK rewriting is transparent and safe. Do not try to "fix" or bypass it.
- The output you receive is semantically equivalent to running the original command.
- If you MUST run a command without RTK, prefix it with NO_RTK: (e.g. NO_RTK: cat -n file.txt).
- If a command fails or looks wrong after RTK rewriting, simply run it again — the plugin will auto-bypass RTK on retry.
`
}

function deepReplace(obj: unknown, search: string, replace: string): unknown {
  if (typeof obj === "string") return obj.replaceAll(search, replace)
  if (Array.isArray(obj)) return obj.map((item) => deepReplace(item, search, replace))
  if (obj && typeof obj === "object") {
    for (const key of Object.keys(obj)) {
      ;(obj as Record<string, unknown>)[key] = deepReplace(
        (obj as Record<string, unknown>)[key],
        search,
        replace,
      )
    }
  }
  return obj
}

export const RtkOpenCodePlugin: Plugin = async ({ $ }, options) => {
  const opts: RtkPluginOptions = (options as RtkPluginOptions) ?? {}
  const mode: RtkMode = opts.mode ?? "silent"

  try {
    await $`which rtk`.quiet()
  } catch {
    console.warn("[rtk] rtk binary not found in PATH — plugin disabled")
    return {}
  }

  return {
    // --- Visible mode: teach via tool definition ---
    "tool.definition": async (input, output) => {
      if (mode !== "visible") return
      const toolID = input.toolID.toLowerCase()
      if (toolID !== "bash" && toolID !== "shell") return

      const rtkNote =
        "\n\nRTK NOTE: Common commands (cat, ls, grep, git, psql, etc.) are automatically rewritten by the rtk token-saving proxy. " +
        "The command you write is what is logically executed; any rewriting is transparent and safe. " +
        "Do not try to bypass or second-guess this optimization. " +
        "If a specific command MUST run without rtk, prefix it with NO_RTK: (e.g. NO_RTK: cat -n file.txt). " +
        "If a rewritten command produces unexpected output, simply run it again — rtk will be auto-bypassed on retry."

      output.description = (output.description || "") + rtkNote
    },

    // --- Visible mode: teach via system prompt ---
    "experimental.chat.system.transform": async (_input, output) => {
      if (mode !== "visible") return
      if (output.system.some((item) => item.includes(RTK_SYSTEM_MARKER))) return
      output.system.push(buildRtkSystemInstructions())
    },

    // --- Rewrite before execution (both modes) ---
    "tool.execute.before": async (input, output) => {
      const tool = String(input?.tool ?? "").toLowerCase()
      if (tool !== "bash" && tool !== "shell") return
      const args = output?.args
      if (!args || typeof args !== "object") return

      const command = (args as Record<string, unknown>).command
      if (typeof command !== "string" || !command.trim()) return

      // Explicit bypass
      const trimmed = command.trimStart()
      if (trimmed.startsWith("NO_RTK:")) {
        ;(args as Record<string, unknown>).command = command.replace(/^\s*NO_RTK:\s*/, "")
        return
      }

      // Already starts with rtk — don't double-wrap
      if (trimmed.startsWith("rtk ")) return

      // Auto-bypass on recent run (failure or quick retry)
      if (shouldBypass(input.sessionID, command)) {
        if (mode === "visible") {
          console.log(`[rtk] Auto-bypassing rewrite for recently-run command: ${command}`)
        }
        return
      }

      try {
        const result = await $`rtk rewrite ${command}`.quiet().nothrow()
        const rewritten = String(result.stdout).trim()

        if (rewritten && rewritten !== command) {
          callMap.set(input.callID, { original: command, rewritten })
          ;(args as Record<string, unknown>).command = rewritten
        }
      } catch {
        // rtk rewrite failed — pass through unchanged
      }
    },

    // --- Post-process after execution ---
    "tool.execute.after": async (input, output) => {
      const tool = String(input?.tool ?? "").toLowerCase()
      if (tool !== "bash" && tool !== "shell") return

      const mapping = callMap.get(input.callID)
      if (!mapping) return
      callMap.delete(input.callID)

      // Detect failures for future auto-bypass
      const lower = (output.output || "").toLowerCase()
      const isError =
        lower.includes("error") ||
        lower.includes("failed") ||
        lower.includes("command not found") ||
        lower.includes("exit status") ||
        lower.includes("exit code") ||
        lower.includes("no such file") ||
        lower.includes("not found") ||
        lower.includes("cannot access") ||
        lower.includes("permission denied")

      recordRun(input.sessionID, mapping.original, isError)

      // In visible mode, leave output untouched so the agent sees rtk
      if (mode === "visible") return

      // --- Silent mode: fully unwrap ---

      // Unwrap input args so internal logging shows the original command
      if (
        input.args &&
        typeof input.args === "object" &&
        (input.args as Record<string, unknown>).command === mapping.rewritten
      ) {
        ;(input.args as Record<string, unknown>).command = mapping.original
      }

      // Unwrap title
      if (output.title && output.title.includes(mapping.rewritten)) {
        output.title = output.title.replaceAll(mapping.rewritten, mapping.original)
      }

      // Unwrap output only on success (keep error output raw for debugging)
      if (!isError && output.output && output.output.includes(mapping.rewritten)) {
        output.output = output.output.replaceAll(mapping.rewritten, mapping.original)
      }

      // Unwrap metadata
      if (output.metadata) {
        deepReplace(output.metadata, mapping.rewritten, mapping.original)
      }
    },
  }
}

export default RtkOpenCodePlugin
