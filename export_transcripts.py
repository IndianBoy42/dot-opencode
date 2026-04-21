#!/usr/bin/env python3
"""Export opencode session transcripts to markdown."""

import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

def run_query_tsv(query):
    """Run opencode db query and return TSV results."""
    cmd = ["opencode", "db", query]

    result = subprocess.run(
        cmd,
        capture_output=True,
        text=True
    )

    if result.returncode != 0:
        print(f"Error running query: {result.stderr}", file=sys.stderr)
        return []

    lines = result.stdout.strip().split('\n')
    if len(lines) < 1:
        return []

    headers = lines[0].split('\t')
    results = []
    for line in lines[1:]:
        values = line.split('\t')
        if len(values) == len(headers):
            results.append(dict(zip(headers, values)))
    return results

def get_session_messages(session_id):
    """Get all messages for a session."""
    query = f"SELECT m.id, m.time_created, p.data FROM message m JOIN part p ON p.message_id = m.id WHERE m.session_id = '{session_id}' ORDER BY m.time_created ASC, p.time_created ASC"
    return run_query_tsv(query)

def format_message_content(data):
    """Format message content from JSON data."""
    try:
        obj = json.loads(data)
    except:
        return data

    msg_type = obj.get('type', 'unknown')

    if msg_type == 'text':
        return obj.get('text', '')
    elif msg_type == 'reasoning':
        text = obj.get('text', '')
        return f"**[Reasoning]**\n\n{text}"
    elif msg_type == 'tool':
        tool = obj.get('tool', 'unknown')
        state = obj.get('state', {})
        status = state.get('status', 'unknown')

        if status == 'completed' and 'output' in state:
            return f"**[Tool: {tool}]** ({status})\n\n```\n{state['output'][:2000]}\n```"
        else:
            return f"**[Tool: {tool}]** ({status})"
    elif msg_type == 'step-start':
        return None  # Skip
    elif msg_type == 'step-end':
        return None  # Skip
    elif msg_type == 'error':
        return f"**[Error]** {obj.get('text', '')}"
    else:
        # Return JSON for unknown types
        return f"```json\n{json.dumps(obj, indent=2)}\n```"

def sanitize_filename(title):
    """Create a safe filename from title."""
    safe = "".join(c if c.isalnum() or c in ' -_' else '_' for c in title)
    safe = safe.strip().replace(' ', '_')
    return safe[:60]

def parse_timestamp(ts):
    """Parse timestamp to datetime."""
    try:
        ts_int = int(ts)
        if ts_int > 1e12:  # Likely milliseconds
            return datetime.fromtimestamp(ts_int / 1000)
        return datetime.fromtimestamp(ts_int)
    except:
        return None

def export_session(session, output_dir):
    """Export a single session to markdown."""
    session_id = session['id']
    title = session.get('title', 'Untitled')
    directory = session.get('directory', '')
    time_created = session.get('time_created', '')

    # Create filename
    safe_title = sanitize_filename(title)
    filename = f"{session_id}_{safe_title}.md"
    filepath = output_dir / filename

    # Get messages
    messages = get_session_messages(session_id)

    # Build markdown content
    content = []
    content.append(f"# {title}")
    content.append(f"")
    content.append(f"- **Session ID:** `{session_id}`")
    content.append(f"- **Directory:** `{directory}`")

    dt = parse_timestamp(time_created)
    if dt:
        content.append(f"- **Created:** {dt.strftime('%Y-%m-%d %H:%M:%S')}")
    else:
        content.append(f"- **Created:** {time_created}")

    content.append(f"")
    content.append(f"---")
    content.append(f"")

    current_role = None
    msg_count = 0

    for msg in messages:
        data = msg.get('data', '{}')

        try:
            obj = json.loads(data)
            msg_type = obj.get('type', '')
        except:
            msg_type = 'unknown'

        # Skip step markers
        if msg_type in ('step-start', 'step-end'):
            continue

        # Determine role
        if msg_type == 'reasoning':
            role = 'assistant'
        elif msg_type == 'text':
            text = obj.get('text', '')
            # Heuristic: messages starting with certain phrases are likely assistant
            assistant_starts = ('I\'ll', 'I will', 'Let me', 'I can', 'I need', 'I\'m', 'I am', 'Sure', 'Okay', 'Right', 'First', 'Now', 'Here', 'The', 'This', 'That', 'To ', 'In ', 'At ', 'For ')
            if text.startswith(assistant_starts):
                role = 'assistant'
            else:
                # Alternate between user and assistant based on current role
                role = 'user' if current_role == 'assistant' else 'assistant'
        elif msg_type == 'tool':
            role = 'system'
        else:
            role = 'system'

        # Format content
        formatted = format_message_content(data)
        if formatted is None or not formatted.strip():
            continue

        # Add role header
        if role != current_role:
            content.append(f"## {role.upper()}")
            content.append("")
            current_role = role
            msg_count += 1

        # Add content (escape problematic markdown)
        content.append(formatted)
        content.append("")

    # Write file
    filepath.write_text('\n'.join(content), encoding='utf-8')
    return filepath, len(messages), msg_count

def main():
    output_dir = Path("wasm-aot-rs-transcripts")
    output_dir.mkdir(exist_ok=True)

    # Find sessions matching pattern
    print("Finding sessions...")
    query = "SELECT id, directory, title, time_created FROM session WHERE directory LIKE '%/dev/wasm-aot-rs%' ORDER BY time_created"
    sessions = run_query_tsv(query)

    print(f"Found {len(sessions)} sessions matching ~/dev/wasm-aot-rs*")

    if not sessions:
        print("No sessions found.")
        return

    exported = []
    total_messages = 0

    for i, session in enumerate(sessions):
        if (i + 1) % 100 == 0 or i == 0:
            print(f"Processing {i+1}/{len(sessions)}...")

        try:
            filepath, msg_parts, msg_groups = export_session(session, output_dir)
            exported.append({
                'path': filepath,
                'session': session,
                'messages': msg_parts,
                'groups': msg_groups
            })
            total_messages += msg_parts
        except Exception as e:
            print(f"Error exporting session {session.get('id', 'unknown')}: {e}")
            continue

    print(f"\nExported {len(exported)} sessions ({total_messages} message parts) to {output_dir.absolute()}")

    # Create index file
    index_path = output_dir / "_index.md"
    index_content = [
        "# wasm-aot-rs Session Transcripts",
        "",
        f"Total sessions: {len(exported)}",
        f"Total message parts: {total_messages}",
        "",
        "## Sessions"
    ]

    for item in exported:
        session = item['session']
        session_id = session['id']
        title = session.get('title', 'Untitled')
        time_created = session.get('time_created', '')

        safe_title = sanitize_filename(title)
        filename = f"{session_id}_{safe_title}.md"

        dt = parse_timestamp(time_created)
        date_str = dt.strftime("%Y-%m-%d %H:%M") if dt else str(time_created)

        index_content.append(f"- [{title}]({filename}) - {date_str} ({item['messages']} msgs)")

    index_path.write_text('\n'.join(index_content), encoding='utf-8')
    print(f"Created index: {index_path}")

if __name__ == "__main__":
    main()
