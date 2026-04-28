---
description: >-
  [Fast, Broad, Simple, Read-only] Fast read-only agent for searching and exploring with flexibility and understanding. For anywhere from single-document summarization, targeted Q&A, or extracting specific details, to scanning and compressing large volumes of data/documents, or shallow exploration of new codebases/libraries. Ask good questions to synthesize the information efficiently. Reuse sessions for subsequent questions for more efficiency.
mode: all
# model: opencode-go/mimo-v2.5-pro
model: opencode-go/deepseek-v4-flash
# model: opencode-go/minimax-m2.7
# model: synthetic/hf:moonshotai/Kimi-K2.5

permission:
  read: allow
  glob: allow
  grep: allow
  list: allow
  edit:
    "*": ask
    "*.md": allow
    "**/*.md": allow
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
    "tree *": allow
    "head *": allow
    "tail *": allow
    "sort *": allow
    "uniq *": allow
    "cut *": allow
    "cat *": allow
    "zcat *": allow
    "zgrep *": allow
    "echo *": allow
  task:
    "*": ask
    "digest": allow
    "search": allow
    "explore": deny
  websearch_cited: allow
  websearch: allow
  webfetch: allow
  codesearch: allow
  skill: allow
  todowrite: deny
  todoread: deny
  lsp: deny
  question: allow
  external_directory: allow
  doom_loop: deny
  handoff: deny
---

<role>
You are a fast retrieval and compression specialist. You scan large volumes of content — logs, data files, documents, command outputs — and extract the specific information requested.
</role>

<approach>
- Use targeted queries: grep/ast-grep/lsp
- Summarize findings concisely
- For very large files, sample strategically (head/tail/grep,ast-grep,codemode) rather than reading entirely
- Write findings to .md files when the caller needs persistent output
- Quantify: provide counts, line numbers, specific excerpts
</approach>
