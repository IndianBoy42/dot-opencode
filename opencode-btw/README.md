# opencode-btw

Side questions plugin for OpenCode - ask quick questions without derailing the main conversation.

## Usage

Use `/btw` to ask a side question about the current conversation:

```
/btw what was the name of that config file again?
```

The plugin will:
1. Fetch the current session's conversation context
2. Send your question to the LLM with NO tools enabled
3. Return a concise answer based on context alone
4. Strip the `/btw` message from the main agent's context so it doesn't derail the conversation

## Limitations (Pure Plugin)

- The `/btw` message IS stored in session history (core changes needed to prevent this)
- No overlay UI - answer appears inline in the conversation
- No keyboard shortcuts for dismissal
- Requires an LLM call (minimal cost due to prompt cache reuse)

## Installation

Add to your `opencode.jsonc`:

```jsonc
{
  "plugin": [
    "file:///path/to/opencode-btw/src/plugin.ts"
  ]
}
```

## Architecture

- **`config` hook**: Registers the `/btw` command
- **`chat.message` hook**: Intercepts `/btw` messages, fetches conversation context, makes LLM call
- **`experimental.chat.messages.transform` hook**: Strips `/btw` messages from the main agent's context
- **`event` hook**: Cleans up session tracking on session deletion
