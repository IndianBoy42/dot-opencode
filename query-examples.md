# User Message Export - Query Examples

## JSON Schema

```typescript
{
  exportedAt: string,              // ISO timestamp of export
  totalMessages: number,           // Total user messages exported
  steeringMessages: number,        // Count of steering/interrupt messages
  firstMessages: number,           // Count of first messages in sessions
  agentChanges: number,            // Count of agent transitions
  directories: number,             // Number of unique directories
  byDirectory: {                   // Nested structure:
    [directory: string]: {         // Working directory path
      [sessionID: string]: [{     // Session ID
        message: {
          id: string,              // Message ID
          role: "user",
          agent: string,           // Agent name (plan, build, explore, etc.)
          model: { providerID, modelID, variant? },
          time: { created: number },
          content: string,         // Full text content
          parts: [{               // Message parts
            id: string,
            type: "text" | "subtask" | "tool" | ...,
            text?: string,
            synthetic: boolean,    // true if system-generated
            metadata?: object
          }],
          flags: {
            isSteering: boolean,   // Interrupted running agent
            isSubtask: boolean,    // Contains subtask parts
            isCommand: boolean,    // Slash command invocation
            isFirstMessage: boolean, // First in session
            agentChanged: boolean, // Different from previous message
            hasSyntheticParts: boolean
          },
          agentTransition: {       // Only if agentChanged
            from: string,          // Previous agent
            to: string             // Current agent
          } | null
        },
        session: {
          id: string,
          title: string,           // Session title
          slug: string,            // Session slug
          created: number          // Session creation timestamp
        }
      }]
    }
  }
}
```

## Data Structure

Each message now includes:

- `message.flags.isFirstMessage` - true if first user message in session
- `message.flags.agentChanged` - true if agent changed from previous message
- `message.agentTransition` - { from: "old_agent", to: "new_agent" } when changed
- `message.agent` - the agent name for this message

## Query Examples

### 1. Initial User Messages (First Message of New Session)

```bash
# Get all first messages
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.isFirstMessage)
]' user-messages-*.json

# Count by agent type
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.isFirstMessage)
] | group_by(.message.agent) | map({agent: .[0].message.agent, count: length})' user-messages-*.json

# Find first messages containing specific text
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.isFirstMessage and (.message.content | contains("help")))
] | .[0:5]' user-messages-*.json
```

### 2. Filter by Agent Type/Name

```bash
# All messages from "plan" agent
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.agent == "plan")
] | length' user-messages-*.json

# Messages from specific agents
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.agent | IN("plan", "build", "explore"))
]' user-messages-*.json

# Count messages per agent
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[]
] | group_by(.message.agent) | map({agent: .[0].message.agent, count: length}) | sort_by(.count) | reverse' user-messages-*.json
```

### 3. Agent Transitions (Plan → Build, etc.)

```bash
# All agent transitions
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.agentChanged)
] | .[0:10]' user-messages-*.json

# Plan to Build transitions specifically
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(
    .message.agentTransition and
    .message.agentTransition.from == "plan" and
    .message.agentTransition.to == "build"
  )
]' user-messages-*.json

# Build to Coordinator transitions
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(
    .message.agentTransition and
    .message.agentTransition.from == "build" and
    .message.agentTransition.to | contains("coordinator")
  )
]' user-messages-*.json

# All unique transition types with counts
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.agentTransition)
] | group_by(.message.agentTransition | "\(.from)->\(.to)") |
  map({
    transition: "\(.[0].message.agentTransition.from) → \(.[0].message.agentTransition.to)",
    count: length
  }) | sort_by(.count) | reverse' user-messages-*.json

# Transitions in a specific directory
jq '[
  .byDirectory."/home/anshuman/git-builds/opencode" |
  to_entries |
  .[].value[] |
  select(.message.flags.agentChanged)
]' user-messages-*.json
```

### 4. Combined Filters

```bash
# First messages that started with "plan" agent
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.isFirstMessage and .message.agent == "plan")
]' user-messages-*.json

# Steering messages that caused agent transitions
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[].value[] |
  select(.message.flags.isSteering and .message.flags.agentChanged)
]' user-messages-*.json

# Messages by agent in specific directory
jq '[
  .byDirectory."/home/anshuman/git-builds/opencode" |
  to_entries |
  .[].value[] |
  select(.message.agent == "build")
] | length' user-messages-*.json
```

### 5. Session-Level Analysis

```bash
# Sessions with agent changes
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[] |
  select(.value | map(.message.flags.agentChanged) | any)
] | map({
  session_id: .key,
  title: .value[0].session.title,
  directory: .value[0].session.directory,
  transitions: [
    .value[] | select(.message.agentTransition) |
    "\(.message.agentTransition.from) → \(.message.agentTransition.to)"
  ]
})' user-messages-*.json

# Sessions with multiple agents
jq '[
  .byDirectory |
  to_entries |
  .[].value |
  to_entries |
  .[] |
  {
    session: .key,
    agents: [.value[].message.agent] | unique
  } |
  select(.agents | length > 1)
]' user-messages-*.json
```

## Python Examples

```python
import json

with open('user-messages-1775741016405.json') as f:
    data = json.load(f)

# Flatten all messages
all_msgs = []
for dir_path, sessions in data['byDirectory'].items():
    for session_id, msgs in sessions.items():
        for msg in msgs:
            all_msgs.append({
                'directory': dir_path,
                'session_id': session_id,
                **msg
            })

# 1. First messages
first_messages = [m for m in all_msgs if m['message']['flags']['isFirstMessage']]

# 2. By agent
plan_msgs = [m for m in all_msgs if m['message']['agent'] == 'plan']

# 3. Agent transitions
transitions = [m for m in all_msgs if m['message']['flags']['agentChanged']]
plan_to_build = [m for m in transitions
                 if m['message']['agentTransition']['from'] == 'plan'
                 and m['message']['agentTransition']['to'] == 'build']

# Count by agent
from collections import Counter
agent_counts = Counter(m['message']['agent'] for m in all_msgs)
```
