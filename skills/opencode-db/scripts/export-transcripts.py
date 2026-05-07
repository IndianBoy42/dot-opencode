#!/usr/bin/env -S uv run --script
# /// script
# dependencies = []
# ///
"""
Export opencode session transcripts as formatted text files.

Usage:
  # By session ID(s)
  uv run export-transcripts.py ses_abc123 ses_def456

  # Search and export by title keyword
  uv run export-transcripts.py --search-title "CRSF"

  # Search and export by directory path
  uv run export-transcripts.py --search-dir "/home/user/project"

  # Search by directory substring
  uv run export-transcripts.py --search-dir-like "decktx"

  # Custom output directory
  uv run export-transcripts.py --output ./my_transcripts ses_abc123

  # Pipe session IDs from another query
  opencode db "SELECT id FROM session WHERE title LIKE '%CRSF%'" | \
    uv run export-transcripts.py --from-stdin
"""

import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path


def run_query(sql: str) -> list:
    """Run an opencode db SQL query and return parsed JSON results."""
    result = subprocess.run(
        ["opencode", "db", sql, "--format", "json"],
        capture_output=True, text=True, timeout=30,
    )
    if result.returncode != 0:
        print(f"  [ERROR] Query failed: {result.stderr}", file=sys.stderr)
        return []
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError:
        print(f"  [ERROR] Non-JSON response: {result.stdout[:200]}", file=sys.stderr)
        return []


def lookup_sessions(search_title: str | None = None,
                    search_dir: str | None = None,
                    search_dir_like: str | None = None) -> list[dict]:
    """Find sessions matching search criteria."""
    if search_title:
        return run_query(
            f"SELECT id, title, directory, slug, "
            f"datetime(time_created/1000, 'unixepoch') AS created "
            f"FROM session WHERE title LIKE '%{search_title}%' "
            f"ORDER BY time_created DESC"
        )
    if search_dir:
        return run_query(
            f"SELECT id, title, directory, slug, "
            f"datetime(time_created/1000, 'unixepoch') AS created "
            f"FROM session WHERE directory = '{search_dir}' "
            f"ORDER BY time_created DESC"
        )
    if search_dir_like:
        return run_query(
            f"SELECT id, title, directory, slug, "
            f"datetime(time_created/1000, 'unixepoch') AS created "
            f"FROM session WHERE directory LIKE '%{search_dir_like}%' "
            f"ORDER BY time_created DESC"
        )
    return []


def get_session_info(session_id: str) -> dict | None:
    rows = run_query(
        f"SELECT id, title, slug, directory, "
        f"datetime(time_created/1000, 'unixepoch') AS created, "
        f"datetime(time_updated/1000, 'unixepoch') AS updated "
        f"FROM session WHERE id = '{session_id}'"
    )
    return rows[0] if rows else None


def get_messages(session_id: str) -> list:
    return run_query(
        f"SELECT id, "
        f"json_extract(data, '$.role') AS role, "
        f"json_extract(data, '$.modelID') AS model, "
        f"json_extract(data, '$.providerID') AS provider, "
        f"json_extract(data, '$.mode') AS mode, "
        f"json_extract(data, '$.agent') AS agent, "
        f"datetime(json_extract(data, '$.time.created')/1000, 'unixepoch') AS created "
        f"FROM message WHERE session_id = '{session_id}' ORDER BY time_created"
    )


def get_parts(message_id: str) -> list:
    return run_query(
        f"SELECT id, "
        f"json_extract(data, '$.type') AS part_type, "
        f"json_extract(data, '$.text') AS text, "
        f"json_extract(data, '$.tool') AS tool, "
        f"json_extract(data, '$.input') AS tool_input "
        f"FROM part WHERE message_id = '{message_id}' ORDER BY time_created"
    )


def format_transcript(info: dict, messages: list) -> str:
    lines = []
    lines.append("=" * 80)
    lines.append(f"SESSION: {info['title']}")
    lines.append(f"Slug:    {info['slug']}")
    lines.append(f"ID:      {info['id']}")
    lines.append(f"Dir:     {info['directory']}")
    lines.append(f"Created: {info['created']}")
    lines.append(f"Updated: {info['updated']}")
    lines.append("=" * 80)
    lines.append("")

    for msg in messages:
        role = msg.get("role") or "unknown"
        model = msg.get("model") or ""
        mode = msg.get("mode") or ""
        created = msg.get("created") or ""

        header_parts = [f"[{created}] {role.upper()}"]
        if model:
            header_parts.append(f"model: {model}")
        if mode:
            header_parts.append(f"mode: {mode}")
        header = "  |  ".join(header_parts)

        lines.append(header)
        lines.append("-" * len(header))
        lines.append("")

        parts = get_parts(msg["id"])
        for part in parts:
            part_type = part.get("part_type", "")
            text = part.get("text") or ""
            tool = part.get("tool") or ""
            tool_input = part.get("tool_input") or ""

            if part_type == "reasoning":
                text_str = text
                if len(text_str) > 500:
                    lines.append(f"[reasoning: {len(text_str)} chars]")
                    lines.append(text_str[:500] + "...")
                elif text_str:
                    lines.append("[reasoning]")
                    lines.append(text_str)
                lines.append("")

            elif part_type == "text":
                if text:
                    lines.append(text)
                    lines.append("")

            elif part_type == "tool-use":
                lines.append(f"[tool-use: {tool}]")
                if tool_input and len(tool_input) < 2000:
                    try:
                        formatted = json.loads(tool_input)
                        lines.append(json.dumps(formatted, indent=2))
                    except json.JSONDecodeError:
                        lines.append(tool_input[:1000])
                lines.append("")

            elif part_type == "tool-result":
                output = text
                if output and len(output) > 500:
                    lines.append(f"[tool-result: {len(output)} chars]")
                elif output:
                    lines.append("[tool-result]")
                    lines.append(output)
                lines.append("")

            elif part_type == "step-start":
                lines.append("[step-start]")
                lines.append("")

            else:
                lines.append(f"[{part_type}]")
                if text and len(text) < 1000:
                    lines.append(text)
                lines.append("")

        lines.append("---")
        lines.append("")

    return "\n".join(lines)


def sanitize_filename(label: str) -> str:
    """Turn a session title into a safe filename fragment."""
    safe = label.lower().replace(" ", "_")
    safe = "".join(c for c in safe if c.isalnum() or c in "_-.")
    return safe[:60]


def export_session(session_id: str, output_dir: Path) -> tuple[str, int, int]:
    """Export a single session. Returns (filepath, bytes, message_count)."""
    info = get_session_info(session_id)
    if not info:
        print(f"  [SKIP] Session {session_id[:20]}... not found")
        return "", 0, 0

    title = info["title"]
    safe = sanitize_filename(title)
    short_id = session_id[:18]
    filename = f"{short_id}_{safe}.txt"
    outfile = output_dir / filename

    msgs = get_messages(session_id)
    transcript = format_transcript(info, msgs)

    outfile.write_text(transcript)
    return str(outfile), len(transcript), len(msgs)


def main():
    parser = argparse.ArgumentParser(
        description="Export opencode session transcripts as formatted text files.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument("session_ids", nargs="*", help="Session ID(s) to export")
    parser.add_argument("--search-title", help="Search sessions by title keyword and export")
    parser.add_argument("--search-dir", help="Search sessions by exact directory path and export")
    parser.add_argument("--search-dir-like", help="Search sessions by directory substring and export")
    parser.add_argument("--from-stdin", action="store_true",
                        help="Read session IDs from stdin (one per line)")
    parser.add_argument("--output", "-o", default="./transcripts",
                        help="Output directory (default: ./transcripts)")

    args = parser.parse_args()
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    # Collect session IDs
    session_ids = list(args.session_ids)

    if args.from_stdin:
        stdin_ids = [line.strip() for line in sys.stdin if line.strip()]
        session_ids.extend(stdin_ids)

    # Search modes
    searches = []
    if args.search_title:
        searches.append(("title", args.search_title))
    if args.search_dir:
        searches.append(("dir", args.search_dir))
    if args.search_dir_like:
        searches.append(("dir_like", args.search_dir_like))

    for search_type, term in searches:
        kwargs = {}
        if search_type == "title":
            kwargs["search_title"] = term
        elif search_type == "dir":
            kwargs["search_dir"] = term
        elif search_type == "dir_like":
            kwargs["search_dir_like"] = term

        found = lookup_sessions(**kwargs)
        if not found:
            print(f"No sessions found matching {search_type}: {term}")
            continue

        print(f"\nFound {len(found)} session(s) matching {search_type}: {term}")
        for s in found:
            print(f"  {s['id'][:20]}...  {s['title']}")
            session_ids.append(s["id"])

    if not session_ids:
        parser.print_help()
        print("\nNo session IDs provided. Use positional args, --search-*, or --from-stdin.")
        sys.exit(1)

    # Deduplicate while preserving order
    seen = set()
    unique_ids = []
    for sid in session_ids:
        if sid not in seen:
            seen.add(sid)
            unique_ids.append(sid)

    # Export
    exported = []
    for sid in unique_ids:
        print(f"Exporting {sid[:20]}...")
        path, size, nmsg = export_session(sid, output_dir)
        if path:
            print(f"  -> {path} ({size} bytes, {nmsg} messages)")
            exported.append(path)

    print(f"\nDone. {len(exported)} transcript(s) exported to {output_dir}/")


if __name__ == "__main__":
    main()
