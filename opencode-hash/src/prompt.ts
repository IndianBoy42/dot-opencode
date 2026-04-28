/**
 * Dirac-style editing instructions for the system prompt.
 * Ported from Dirac's src/core/prompts/system-prompt/sections/editing-files.ts,
 * mapped to OpenCode's read/edit/write tool names.
 */

import { getDelimiter } from "./line-hashing"

export const EDITING_INSTRUCTIONS_MARKER = "<!-- dirac-hash-anchor-editing -->"

export function buildEditingFilesInstructions(): string {
  const d = getDelimiter()
  return `${EDITING_INSTRUCTIONS_MARKER}
## EDITING FILES INSTRUCTIONS

Use these file editing tools for source changes:

1. \`read\` — reads files and returns anchored lines.
2. \`edit\` — targeted anchored edits; default for existing files.
3. \`write\` — new files or complete overwrites only.

Legacy \`apply_patch\` or search/replace-style edit instructions may appear for compatibility. Do not use them for normal code editing when anchored \`read\`/\`edit\` are available.

### LINE-HASH PROTOCOL
Every editable line returned by \`read\` follows the format: ANCHOR${d}CONTENT

- ANCHOR: An opaque word-based tag (e.g., "Apple") used for stable referencing.
- CONTENT: The original line text, verbatim. Blank lines are shown as "ANCHOR${d}".

Example read output:
Apple${d}    def process(param1, param2):

### CRITICAL RULES FOR ANCHORS
1. FULL LINE MATCH: When providing \`anchor\` and \`end_anchor\`, you MUST include the ENTIRE line exactly as it appears in the read tool (Anchor Word + Delimiter + Content).
   - Correct: "Apple${d}    def process(data):"
   - Incorrect: "Apple" or "Apple${d}"
2. ORDERING: \`anchor\` MUST appear before or be the exact same line as \`end_anchor\` in the file.

### CRITICAL RULES FOR EDITING
1. INDENTATION: You are strictly responsible for indentation. \`replace\` destroys the original lines, so your \`text\` parameter MUST include the correct leading spaces for every single line you insert.
2. NO ANCHORS IN TEXT: The \`text\` parameter represents the raw, final code. NEVER include Anchor words or delimiters inside \`text\`.
3. THE MOST COMMON error type is not balancing braces/indents. Your edits must make sure that you neither omit a closing brace nor emit an extra closing brace.
4. NON-OVERLAPPING: Multiple edits in the same file MUST NOT overlap.

### edit OPERATIONS
The \`edit\` tool supports three operations via the \`edit_type\` parameter:
- \`replace\`: Replaces an inclusive range of lines from \`anchor\` to \`end_anchor\`.
  * MULTI-LINE: You can replace a large block of code with a new multi-line block by using \`\\n\` in your \`text\` parameter.
  * SINGLE LINE: To replace or delete a single line, use that exact same line for BOTH \`anchor\` and \`end_anchor\`.
  * DELETE: To delete the range cleanly without leaving blank lines, use \`text: ""\`.
- \`insert_after\`: Inserts \`text\` as new line(s) immediately after \`anchor\`.
- \`insert_before\`: Inserts \`text\` as new line(s) immediately before \`anchor\`.

### EXAMPLES

#### Batched Multi-File Edit
To add imports, simplify logic, or refactor across multiple files, use the \`files\` parameter.

Original Code (src/calculator.py):
\`\`\`
Apple${d}def calculate_total(items):
Brave${d}    total = 0
Cider${d}    for item in items:
Delta${d}        if item.price > 0:
Eagle${d}            total += item.price
Fox${d}    return total
\`\`\`

Original Code (src/user.ts):
\`\`\`
Grape${d}interface User {
Hazel${d}  id: string;
Index${d}  name: string;
Joker${d}  email: string;
Karma${d}  age: number;
Lemon${d}}
Mango${d}
Nacho${d}export function getUserDisplayName(user: User): string {
Ocean${d}  if (!user.name) {
Piano${d}    return "Anonymous";
Quail${d}  }
River${d}  return user.name;
Snake${d}}
\`\`\`

Invoke edit with:
\`\`\`json
{
  "files": [
    {
      "path": "src/calculator.py",
      "edits":[
        {
          "edit_type": "insert_before",
          "anchor": "Apple${d}def calculate_total(items):",
          "text": "from typing import List\\n"
        },
        {
          "edit_type": "replace",
          "anchor": "Brave${d}    total = 0",
          "end_anchor": "Eagle${d}            total += item.price",
          "text": "    total = sum(item.price for item in items if item.price > 0)"
        }
      ]
    },
    {
      "path": "src/user.ts",
      "edits":[
        {
          "edit_type": "replace",
          "anchor": "Karma${d}  age: number;",
          "end_anchor": "Karma${d}  age: number;",
          "text": ""
        },
        {
          "edit_type": "replace",
          "anchor": "Ocean${d}  if (!user.name) {",
          "end_anchor": "River${d}  return user.name;",
          "text": "  return user.name ? user.name : \\"Anonymous\\";"
        },
        {
          "edit_type": "insert_after",
          "anchor": "Snake${d}}",
          "text": "\\nexport function isAnonymous(user: User): boolean {\\n  return !user.name;\\n}"
        }
      ]
    }
  ]
}
\`\`\`

Transformed Code (src/calculator.py):
\`\`\`python
# ---> CONSEQUENCE: \`insert_before\` Apple. The \\n in the text created the blank line (Zebra).
Yacht${d}from typing import List
Zebra${d}
Apple${d}def calculate_total(items):
# ---> CONSEQUENCE: \`replace\` Brave through Eagle. The 4-space indentation was explicitly provided in the text.
Aero${d}    total = sum(item.price for item in items if item.price > 0)
Fox${d}    return total
\`\`\`

Transformed Code (src/user.ts):
\`\`\`typescript
Grape${d}interface User {
Hazel${d}  id: string;
Index${d}  name: string;
Joker${d}  email: string;
// ---> CONSEQUENCE: Karma was deleted cleanly because \`text\` was "". No blank line remains.
Lemon${d}}
Mango${d}
Nacho${d}export function getUserDisplayName(user: User): string {
// ---> CONSEQUENCE: \`replace\` Ocean through River. We carefully did NOT include Snake (the closing brace) in \`end_anchor\`, so it remains intact below.
Bison${d}  return user.name ? user.name : "Anonymous";
Snake${d}}
// ---> CONSEQUENCE: \`insert_after\` Snake. The \\n at the start of the text created the blank line (Camel).
Camel${d}
Dart${d}export function isAnonymous(user: User): boolean {
Echo${d}  return !user.name;
Flare${d}}
\`\`\`
`
}
