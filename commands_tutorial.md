# Custom commands guide (TypeScript SDK)

## Custom Commands in OpenCode (TypeScript SDK)

### Overview

Commands are invokeable prompt templates that can be triggered via `/command-name` in chat, the command palette, or the SDK. They allow you to define reusable prompt patterns with placeholder substitution.

### Command Structure

A command is defined with this schema (from `packages/opencode/src/config/config.ts`):

```typescript
{
  template: string,        // The prompt template
  description?: string,    // Shown in command palette
  agent?: string,          // Which agent to use (defaults to default agent)
  model?: string,          // Override model (format: "provider/model-id")
  subtask?: boolean,       // Run as a subtask (default: inherited from agent mode)
}
```

### Template Placeholders

Templates support two placeholder patterns:

| Placeholder | Description |
|-------------|-------------|
| `$1`, `$2`, etc. | Positional arguments (e.g., `$1` becomes first arg) |
| `$ARGUMENTS` | All remaining arguments as a single string |

**Example template with placeholders:**
```
Review the following commit: $ARGUMENTS

When reviewing, check for:
- Bugs and logic errors
- Security issues
- Performance problems
```

### Defining Commands via Config

In your `opencode.json`:

```json
{
  "command": {
    "my-review": {
      "description": "Review code changes",
      "template": "Review this diff: $ARGUMENTS\n\nFocus on bugs and security issues.",
      "agent": "build",
      "model": "anthropic/claude-3-5-sonnet"
    },
    "explain": {
      "description": "Explain code",
      "template": "Explain this code: $1\n\nProvide a clear summary."
    }
  }
}
```

### SDK Usage

```typescript
import { createOpencodeClient } from "@opencode-ai/sdk/v2"

const client = createOpencodeClient({ baseUrl: "http://localhost:3000" })

// List all available commands
const commands = await client.command.list()
console.log(commands.data) // Array of { name, description, source, hints, ... }

// Execute a command by name
await client.tui.executeCommand({ command: "my-review additional args here" })
```

### Built-in Commands

OpenCode ships with default commands (`packages/opencode/src/command/index.ts`):

| Command | Description |
|---------|-------------|
| `init` | Guided AGENTS.md setup |
| `review` | Review changes (accepts: commit, branch, PR, or defaults to uncommitted) |

### Command Execution Flow

1. User invokes `/command-name` or selects from palette
2. The command's `template` is retrieved
3. Placeholders (`$1`, `$2`, `$ARGUMENTS`) are replaced with actual arguments
4. If `subtask: true`, runs as a separate subtask; otherwise, appends to current session
5. The processed template is sent to the specified agent (or default)
6. `Command.Event.Executed` is published with execution metadata

### Sources

Commands can originate from:
- `"command"` - User-defined in `opencode.json`
- `"mcp"` - From MCP server prompts
- `"skill"` - From installed skills

### Key Implementation Files

- **Command service**: `packages/opencode/src/command/index.ts`
- **Command execution**: `packages/opencode/src/session/prompt.ts` (line 1584+)
- **SDK types**: `packages/sdk/js/src/v2/gen/types.gen.ts` (line 2019: `Command` type)
- **Config schema**: `packages/opencode/src/config/config.ts` (line 503: `Command` schema)

### Plugin Commands (TuiCommand)

For UI-level commands in the TUI (not prompt-based), there's a separate system:

```typescript
// In a plugin's tui function
tui: (api) => {
  const unregister = api.command.register(() => [
    {
      title: "My Command",
      value: "my-command",
      description: "Does something",
      slash: { name: "my", aliases: ["m"] },
      onSelect: () => {
        // Handle command
      }
    }
  ])
  
  // Cleanup
  return () => unregister()
}
```

These appear in the command palette with slash command support (`/my` or `/m`).

# Custom Commands Tutorial

This guide covers how to create and use custom commands in OpenCode.

## What Are Commands?

Commands are **reusable prompt templates** that can be invoked via:
- Typing `/command-name` in the chat input
- Selecting from the command palette (Ctrl+K / Cmd+K)
- Programmatically via the SDK

## Two Types of Commands

| Type | Description | Use Case |
|------|-------------|----------|
| **Prompt Commands** | Generate prompts with placeholders, sent to an agent | Reusable prompt templates like "review", "explain", "refactor" |
| **TuiCommands** (Plugins) | Register UI actions in the command palette | Shortcuts, toggles, navigation |

---

## Prompt Commands

### Step 1: Define Your Command

Add commands to your `opencode.json` config file:

```json
{
  "command": {
    "review-pr": {
      "description": "Review a GitHub pull request",
      "template": "Review this pull request.\n\nPR: $ARGUMENTS\n\nFocus on:\n1. Bugs and logic errors\n2. Security vulnerabilities\n3. Performance issues\n4. Code style violations",
      "agent": "build",
      "model": "anthropic/claude-3-5-sonnet"
    },
    "explain-code": {
      "description": "Explain what code does",
      "template": "Explain this code in simple terms:\n\n$ARGUMENTS"
    },
    "write-tests": {
      "description": "Write tests for a function",
      "template": "Write comprehensive tests for:\n\n$1\n\nRequirements:\n$ARGUMENTS"
    }
  }
}
```

### Step 2: Understand Placeholders

Placeholders let you pass dynamic arguments into your templates:

| Placeholder | Behavior |
|-------------|----------|
| `$1`, `$2`, `$3`... | Replaced with the 1st, 2nd, 3rd... argument |
| `$ARGUMENTS` | Replaced with *all* remaining arguments as a single string |

**Example:**
```
Template: "Review $1\n\nScope: $ARGUMENTS"
Input:    /review-pr auth-module --focus=security
Result:   "Review auth-module\n\nScope: --focus=security"
```

### Step 3: Invoke Your Command

**In chat:**
```
/review-pr https://github.com/org/repo/pull/123
```

**With additional context:**
```
/explain-code
```

This will prompt for input.

### Command Options

| Option | Type | Description |
|--------|------|-------------|
| `template` | string | **Required.** The prompt template |
| `description` | string | Shown in command palette |
| `agent` | string | Which agent to use (defaults to your default agent) |
| `model` | string | Override model (format: `"provider/model-id"`) |
| `subtask` | boolean | Run as separate subtask (useful for long-running tasks) |

---

## SDK Usage

### Prerequisites

```typescript
import { createOpencodeClient } from "@opencode-ai/sdk/v2"
```

### Connect to OpenCode

```typescript
const client = createOpencodeClient({ 
  baseUrl: "http://localhost:3000"  // Default local address
})
```

### List Available Commands

```typescript
const response = await client.command.list()

for (const cmd of response.data) {
  console.log(`${cmd.name}: ${cmd.description}`)
  console.log(`  Source: ${cmd.source}`)  // "command", "mcp", or "skill"
  console.log(`  Hints: ${cmd.hints}`)   // Placeholders like ["$1", "$ARGUMENTS"]
}
```

### Execute a Command

```typescript
// Trigger /my-command with arguments
await client.tui.executeCommand({ 
  command: "my-command arg1 arg2" 
})
```

### Check Execution Status

Commands publish events when executed. To monitor:

```typescript
// The Command.Event.Executed event is published with:
{
  name: "my-command",           // Command name
  sessionID: "sess_xxx",        // Session that ran it
  arguments: "arg1 arg2",       // What was passed
  messageID: "msg_xxx"          // The resulting message
}
```

---

## Plugin TuiCommands

TuiCommands are for **plugin authors** who want to add items to the command palette or define slash commands.

### Basic Example

```typescript
// In your plugin's tui export
import type { TuiPluginApi } from "@opencode-ai/plugin"

export const tui: TuiPlugin = async (api: TuiPluginApi) => {
  // Register commands
  const unregister = api.command.register(() => [
    {
      title: "Open Repository Settings",
      value: "settings",
      description: "Open the repository configuration",
      category: "Settings",
      keybind: "ctrl+,",        // Optional keyboard shortcut
      slash: { name: "settings" },  // Enables /settings invocation
      
      onSelect: () => {
        api.route.navigate("settings")
      }
    },
    {
      title: "Toggle Theme",
      value: "toggle-theme",
      description: "Switch between light and dark mode",
      slash: { name: "theme", aliases: ["t"] },
      
      onSelect: () => {
        const current = api.theme.current
        api.theme.set(current === "dark" ? "light" : "dark")
      }
    }
  ])

  // Return cleanup function
  return () => unregister()
}
```

### TuiCommand Properties

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `title` | string | Yes | Display name in palette |
| `value` | string | Yes | Internal identifier |
| `description` | string | No | Subtitle shown in palette |
| `category` | string | No | Groups commands in palette |
| `keybind` | string | No | Keyboard shortcut (e.g., `"ctrl+,"`) |
| `hidden` | boolean | No | Hide from palette (default: false) |
| `enabled` | boolean | No | Enable/disable (default: true) |
| `suggested` | boolean | No | Show at top when matching |
| `slash` | object | No | Configure slash command |
| `onSelect` | function | Yes | Handler when selected |

### Slash Command Configuration

```typescript
slash: {
  name: "mycmd",           // Primary slash name (required for slash)
  aliases: ["mc", "m"]     // Shortcut aliases
}
```

This creates `/mycmd`, `/mc`, and `/m` as valid invocations.

### Triggering Commands Programmatically

```typescript
// Trigger any registered command by value
api.command.trigger("toggle-theme")

// Show the command palette
api.command.show()
```

### Full Plugin Example

```typescript
import type { TuiPlugin, TuiPluginApi } from "@opencode-ai/plugin"

export const tui: TuiPlugin = async (api: TuiPluginApi, _options, _meta) => {
  const unregister = api.command.register(() => [
    {
      title: "Debug: Show Session Info",
      value: "debug-session",
      description: "Print current session details to console",
      category: "Debug",
      hidden: true,  // Hidden from palette, only via /debug
      slash: { name: "debug" },
      
      onSelect: () => {
        const session = api.state.currentSession()
        console.log("Session:", session)
        api.ui.toast({ 
          message: `Session: ${session?.id}`, 
          variant: "info" 
        })
      }
    }
  ])

  return () => unregister()
}
```

---

## Built-in Commands

OpenCode ships with default commands:

### `/init`
Guided setup for creating or updating `AGENTS.md`.

```
/init focus on testing conventions
```

### `/review`
Review code changes. Supports multiple input types:

```
/review                    # Review uncommitted changes
/review abc123            # Review specific commit
/review feature-branch     # Compare branch to HEAD
/review 45                # Review PR #45
/review https://github.com/org/repo/pull/123
```

---

## Common Patterns

### Multi-step Review Command

```json
{
  "command": {
    "security-review": {
      "description": "Full security audit",
      "template": "Perform a security review of:\n\n$ARGUMENTS\n\nCheck for:\n1. SQL injection vulnerabilities\n2. XSS attack surfaces\n3. Authentication/authorization issues\n4. Data exposure risks\n5. Dependency vulnerabilities\n\nProvide a numbered list of findings with severity.",
      "subtask": true,
      "agent": "build"
    }
  }
}
```

### Context-aware Explainer

```json
{
  "command": {
    "explain": {
      "description": "Explain code with context",
      "template": "You are a code documentation assistant.\n\nExplain the following code as if the reader is a senior developer:\n\n$ARGUMENTS\n\nFormat your response as:\n## Overview\n## Key Components\n## Usage Example"
    }
  }
}
```

---

## Troubleshooting

**Command not found?**
- Check the command name matches exactly (case-sensitive)
- Verify it's defined in the correct `opencode.json`
- Run `/help` to see available commands

**Placeholder not working?**
- Ensure `$1`, `$2` are numeric (not `$0` or `$01`)
- `$ARGUMENTS` captures everything after the numbered placeholders

**Command not showing in palette?**
- Set `hidden: true` only if using slash commands
- Check the command is loaded (reload OpenCode if needed)

---

## Reference

| File | Purpose |
|------|---------|
| `packages/opencode/src/command/index.ts` | Command service implementation |
| `packages/opencode/src/session/prompt.ts` | Command execution logic (line 1584+) |
| `packages/opencode/src/config/config.ts` | Command config schema (line 503) |
| `packages/sdk/js/src/v2/gen/types.gen.ts` | SDK type definitions |
| `packages/plugin/src/tui.ts` | TuiCommand plugin API (line 46+) |

---

