# OpenCode Export Latest Plugin

A plugin for OpenCode that exports the latest agent response to a markdown file.

## Installation

```bash
# From the plugin directory
bun install
```

## Usage

Once installed and enabled in OpenCode, you can use it via:

- **Command Palette**: Press `Ctrl+K` (or `Cmd+K`) and select "Export Latest Response"
- **Slash Command**: Type `/export` or `/exp` in the chat input

You'll be prompted for a filename, and the latest agent response will be saved as a `.md` file in your workspace.

## Features

- Exports only the latest agent response (assistant message)
- Prompts for custom filename with `.md` extension
- Saves to the workspace root
- Provides toast notifications for success/error feedback

## Requirements

- OpenCode with plugin support
- Bun runtime

## License

MIT
