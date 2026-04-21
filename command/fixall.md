---
description: Fix all issues from a review report sequentially
subtask: true
---
Prioritize and fix the issues in this review $ARGUMENTS
For each issue first: 
0. create a clean jj commit
1. use deep subagent to carefully investigate and plan a fix for the issue 
2. use agent or expert (depending on the difficulty) to implement the issue. the plan should be clear on the required outcomes and the agent/expert must not try and shortcut or leave any stubs
3. use search or investigate (depending on the difficulty) to review the outcome and quality of the fix and anticipate any future problems.
 the plan should be clear on outcomes that the reviewing agent can use
4. if needed implement the suggestions from the review agent. this should be in a new jj revision
5. move onto the next issue
