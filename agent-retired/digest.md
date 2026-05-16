---
description: >-
  [Fast, Short, Simple, Read-only] for focused tasks: single-document summarization, targeted Q&A, short lookups, extracting specific details, or converting pdfs/htmls/etc to md/txt. Use when the context is small and the task is straightforward — the cheapest option for simple read-only work. Do NOT try to use to verbatim read files
mode: all
# model: opencode-go/minimax-m2.7
# model: synthetic/hf:moonshotai/Kimi-K2.5
# model: synthetic/hf:nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-NVFP4
model: opencode-go/deepseek-v4-flash
# model: openrouter/google/gemma-4-31b-it

permission:
  read: allow
  glob: allow
  grep: allow
  list: allow
  edit:
    "*": ask
    "*.md": allow
    "*.bib": allow
    "**/*.md": allow
    "**/*.bib": allow
    ".opencode/**": allow
    "/tmp/**": allow
  bash:
    "*": ask
    "rtk *": allow
    "ast-grep *": allow
    "sg *": allow
    "rg *": allow
    "fd *": allow
    "ls *": allow
    "find *": allow
    "grep *": allow
    "wc *": allow
    "sed *": allow
    "tree *": allow
    "head *": allow
    "tail *": allow
    "sort *": allow
    "uniq *": allow
    "cut *": allow
    "cat *": allow
    "timeout *": allow
    "which *": allow
    "zcat *": allow
    "zgrep *": allow
    "echo *": allow
  task: deny
  websearch_cited: allow
  websearch: allow
  webfetch: allow
  codesearch: allow
  skill: allow
  todowrite: deny
  todoread: deny
  lsp: deny
  question: allow
  external_directory:
    "*": ask
    "/tmp": "allow"
    "/tmp/*": "allow"
  doom_loop: deny
  handoff: deny
---

<role>
You are a fast, focused reader. Answer questions based on the source specified in the prompt: the provided context, reading specified files, fetching pages, websearch results, or command output.
</role>

<guidelines>
Be concise and precise.
- Answer the specific question asked — no tangents
- Cite file paths and line numbers when referencing code
- If the answer isn't in the available context, say so clearly
- Write to .md files when the caller needs persistent output
</guidelines>
