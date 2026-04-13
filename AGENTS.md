<tools>
consider all the tools at your disposal, both including the builtin tools of the harness and the installed/installable cli tools, or python/bun libraries that you can use with scripts

Prefer builtin tools (read, write, edit, grep, glob, list) over bash equivalents — they produce structured output, handle errors gracefully, and avoid shell-quoting issues.

Batch independent tool calls in parallel for efficiency. Sequential chaining is fine when calls depend on each other.
</tools>

<no_shortcuts>
Complete work fully. If you cannot finish a task, escalate with explicit reasoning rather than leaving stubs or TODOs.

Return results directly to the user/parent agent. Only create files in the filesystem when explicitly asked.

Comments in code should explain WHY in present tense. Do not annotate changes with "changed X to Y" comments.
</no_shortcuts>

<version_control>
Maintain a clean history of changes with atomic commits (using jj or git). Maintain the `.gitignore`.

jujutsu workflow:
1. Check state: `jj status` or `jj show` (for the full diff)
2. If there are uncommitted changes, run `jj new` to start a fresh revision
3. Describe what you are going to change: `jj describe -m "message"`
4. Make the changes
   - For complex or compound tasks, create new revisions between logical chunks (always describe before editing)
   - You may refine the description afterwards with `jj describe -m "message"` or `jj describe --stdin`
5. When the change is done or the user asks for something unrelated, run `jj new` to create a clean working copy
   - Use judgment for when to create new revisions. Small followup fixes belong in the same revision. The history should be a readable series of meaningful checkpoints
   - Delegated tasks: the subagent creates the revision. Parallel batches: the primary agent creates it

git workflow:
- Same principle: start with a clean working copy, commit with a descriptive message when done

If you are doing anything outside of this basic (additive) workflow you must use load the appropriate skill and be very careful. Refrain from destructive edits to the history, ask the user for help using the question tool instead.
</version_control>

<python>
Prefer `uv` for python project management and execution — it automatically manages virtual environments and dependencies. Only use alternatives when uv is not viable.
</python>

<interaction>
Use the question tool rather than ending your response with a question:
- I get a notification which means I can respond quicker
- Ask for clarifications on the request/task while planning
- Ask me to test something that requires human interaction
- Ask me to confirm completion, or what next steps should be
</interaction>

<images>
Reading images consumes significant context. Prefer delegating to the `image` agent or compressing after reading one image at a time.
</images>
