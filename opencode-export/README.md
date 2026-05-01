# OpenCode Export Plugin

A plugin for OpenCode that exports session content to markdown files.

## Installation

```bash
bun install
```

## Commands

### Export Latest Response

Exports only the latest agent response to a markdown file.

- **Command Palette**: Press `Ctrl+K` (or `Cmd+K`) and select "Export Latest Response"
- **Slash Command**: Type `/export` or `/exp`

You'll be prompted for a filename, and the latest agent response will be saved as a `.md` file in your workspace.

### Export Recursive

Exports the current session transcript **and** all subagent session transcripts recursively into a subdirectory.

- **Command Palette**: Press `Ctrl+K` (or `Cmd+K`) and select "Export Recursive"
- **Slash Command**: Type `/export-recursive` or `/exp-r`

You'll be prompted for a directory name. The export creates:

```
<dirname>/
  transcript.md          # Root session transcript
  agents/
    <slug>_<name>.md     # Each subagent transcript
    ...
```

Each transcript includes the full conversation (user messages, assistant responses, tool calls, and agent references). Subagent sessions are discovered recursively, so nested subagent-of-subagent transcripts are also included.

## Requirements

- OpenCode with plugin support
- Bun runtime

## License

MIT
