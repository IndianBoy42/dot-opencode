---
description: Plan a multi-step project by breaking down a goal into tasks with agent assignments
subtask: true
---

# Project Planning

Break down the user's goal ($ARGUMENTS) into a structured execution plan.

Load the `software-dev` skill for workflow patterns.

## Process

1. **Understand the goal**: clarify scope, constraints, success criteria
2. **Explore**: identify relevant files, architecture, existing patterns
3. **Decompose**: break into atomic tasks with clear boundaries
4. **Assign agents**: map each task to the cheapest agent tier that can handle it
   - `quick` for isolated, well-defined edits
   - `agent` for complex multi-file implementation
   - `expert` for architectural decisions or novel problems
   - `explore`/`search`/`digest`/`think` for read-only investigation
   - `shell` for CLI operations
   - `vcs` for version control
5. **Sequence**: identify dependencies, mark what can run in parallel
6. **Output**: present the plan as a numbered task list with agent assignments

Inject relevant skills into task descriptions:
- `refactor-workflow` for restructuring tasks
- `review-workflow` for quality checks
- `debug-workflow` for bug investigation
- `research-workflow` for open-ended exploration
