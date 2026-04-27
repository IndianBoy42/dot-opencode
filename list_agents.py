#!/usr/bin/env python3
"""List all opencode agents, their models, and allowed tools in a rich TUI table."""

import json
import re
import sys
from pathlib import Path

CONFIG_DIR = Path.home() / ".config" / "opencode"


def try_import_rich():
    """Try to import rich, suggest install if missing."""
    try:
        from rich import box
        from rich.console import Console
        from rich.table import Table
        from rich.text import Text
        from rich.style import Style
        from rich.columns import Columns
        from rich.panel import Panel

        return (Console, Table, Text, Style, Columns, Panel, box)
    except ImportError:
        return None


def parse_yaml_frontmatter(text: str) -> tuple[dict, str]:
    """Parse YAML frontmatter from markdown file. Returns (frontmatter_dict, body)."""
    # Match --- ... --- at the start
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)", text, re.DOTALL)
    if not m:
        return {}, text

    yaml_text = m.group(1)
    body = m.group(2)

    # Simple YAML parser for flat key-value and nested dicts/lists
    result = {}
    current_key = None
    current_indent = 0
    stack = [result]
    stack_keys = [None]

    for line in yaml_text.split("\n"):
        # Skip comments
        if line.strip().startswith("#"):
            continue
        if not line.strip():
            continue

        indent = len(line) - len(line.lstrip())
        stripped = line.strip()

        # Determine if it's a key-value or list item
        if stripped.startswith("- "):
            # List item
            list_key = stack_keys[-1]
            val = stripped[2:].strip()
            # Remove quotes
            val = val.strip("\"'")
            if isinstance(stack[-1], list):
                stack[-1].append(val)
            elif isinstance(stack[-1], dict) and list_key:
                if list_key not in stack[-1]:
                    stack[-1][list_key] = []
                stack[-1][list_key].append(val)
        elif ":" in stripped:
            key, _, val = stripped.partition(":")
            key = key.strip()
            val = val.strip()

            # Adjust stack based on indent
            while indent < current_indent and len(stack) > 1:
                stack.pop()
                stack_keys.pop()
                current_indent -= 2

            if val == "" or val == "|" or val == ">" or val == "|-":
                # Start of nested block
                current_key = key
                new_dict = {}
                if isinstance(stack[-1], dict):
                    stack[-1][key] = new_dict
                stack.append(new_dict)
                stack_keys.append(key)
                current_indent = indent + 2
            else:
                # Remove quotes
                val = val.strip("\"'")
                if val == "true":
                    val = True
                elif val == "false":
                    val = False
                if isinstance(stack[-1], dict):
                    stack[-1][key] = val
                current_key = key
                current_indent = indent
        else:
            # Continuation of previous value (multiline string)
            if current_key and isinstance(stack[-1], dict):
                prev = stack[-1].get(current_key, "")
                stack[-1][current_key] = (prev + " " + stripped).strip()

    return result, body


def collect_agents():
    """Collect all agent definitions from agent/*.md and opencode.jsonc."""
    agents = {}

    # 1. Parse individual agent files from agent/ directory
    agent_dir = CONFIG_DIR / "agent"
    if agent_dir.exists():
        for f in sorted(agent_dir.glob("*.md")):
            name = f.stem
            fm, body = parse_yaml_frontmatter(f.read_text())
            if fm:
                agents[name] = {
                    "name": name,
                    "description": fm.get("description", ""),
                    "model": fm.get("model", ""),
                    "variant": fm.get("variant", ""),
                    "mode": fm.get("mode", "all"),
                    "permissions": fm.get("permission", {}),
                    "source": f"agent/{f.name}",
                }

    # 2. Parse opencode.jsonc for inline agent definitions
    config_file = CONFIG_DIR / "opencode.jsonc"
    default_agent = ""
    if config_file.exists():
        raw = config_file.read_text()

        # Strip JSONC comments properly: respect string literals
        def strip_jsonc_comments(text: str) -> str:
            """Remove // and /* */ comments from JSONC, respecting strings."""
            result = []
            i = 0
            in_string = False
            string_char = None
            while i < len(text):
                ch = text[i]
                if in_string:
                    if ch == "\\":
                        result.append(ch)
                        i += 1
                        if i < len(text):
                            result.append(text[i])
                            i += 1
                    elif ch == string_char:
                        in_string = False
                        string_char = None
                        result.append(ch)
                        i += 1
                    else:
                        result.append(ch)
                        i += 1
                elif ch in ('"', "'"):
                    in_string = True
                    string_char = ch
                    result.append(ch)
                    i += 1
                elif ch == "/" and i + 1 < len(text):
                    if text[i + 1] == "/":
                        i += 2
                        while i < len(text) and text[i] != "\n":
                            i += 1
                    elif text[i + 1] == "*":
                        i += 2
                        while i < len(text) - 1 and not (text[i] == "*" and text[i + 1] == "/"):
                            i += 1
                        i += 2
                    else:
                        result.append(ch)
                        i += 1
                else:
                    result.append(ch)
                    i += 1
            return "".join(result)

        json_text = strip_jsonc_comments(raw)
        json_text = re.sub(r",\s*([}\]])", r"\1", json_text)
        try:
            config = json.loads(json_text)
        except json.JSONDecodeError:
            config = {}

        default_agent = config.get("default_agent", "")
        default_model = config.get("model", "")
        small_model = config.get("small_model", "")

        # Inline agent definitions (merge with agent files)
        for name, cfg in config.get("agent", {}).items():
            if name in agents:
                agents[name].update(
                    {
                        "name": name,
                        "model": cfg.get("model", agents[name]["model"]),
                        "variant": cfg.get("variant", agents[name].get("variant", "")),
                        "mode": cfg.get("mode", agents[name]["mode"]),
                        "description": cfg.get("description", agents[name]["description"]),
                    }
                )
            else:
                agents[name] = {
                    "name": name,
                    "description": cfg.get("description", ""),
                    "model": cfg.get("model", ""),
                    "variant": "",
                    "mode": cfg.get("mode", "all"),
                    "permissions": {},
                    "source": "opencode.jsonc",
                }

    return agents, {
        "default_model": default_model,
        "small_model": small_model,
        "default_agent": default_agent,
    }


def collect_all_models(agent_data):
    """Collect all unique models across all agents for dedup highlighting."""
    models = set()
    for a in agent_data.values():
        m = a.get("model", "")
        if m:
            for mm in m.split(","):
                models.add(mm.strip())
    return models


def format_permissions(perms: dict) -> str:
    """Format permissions dict into a readable string."""
    if not perms:
        return ""

    allowed = []
    denied = []
    ask_ops = []

    for key, val in sorted(perms.items()):
        if isinstance(val, str):
            label = val
        elif isinstance(val, bool):
            label = "allow" if val else "deny"
        elif isinstance(val, dict):
            # Complex nested permission like task or edit with sub-keys
            sub_items = []
            for sk, sv in sorted(val.items()):
                if isinstance(sv, str):
                    sub_items.append(f"{sk}:{sv}")
                elif isinstance(sv, bool):
                    sub_items.append(f"{sk}:{'allow' if sv else 'deny'}")
            label = ", ".join(sub_items)
        elif isinstance(val, list):
            label = ", ".join(str(v) for v in val)
        else:
            label = str(val)

        if "deny" in label.lower() or label == "deny":
            denied.append(key)
        elif "ask" in label.lower():
            ask_ops.append(f"{key}?")
        else:
            allowed.append(key)

    parts = []
    if allowed:
        parts.append(f"[green]{', '.join(allowed)}[/green]")
    if ask_ops:
        parts.append(f"[yellow]{', '.join(ask_ops)}[/yellow]")
    if denied:
        parts.append(f"[red]{', '.join(denied)}[/red]")

    return " | ".join(parts)


def main():
    rich = try_import_rich()
    if rich is None:
        print(
            "This script requires 'rich'. Install it with: pip install rich",
            file=sys.stderr,
        )
        sys.exit(1)

    Console, Table, Text, Style, Columns, Panel, box = rich

    console = Console()
    agents, config = collect_agents()

    # Show global config
    da = config.get("default_agent", "")
    da_display = f"[bold green]{da}[/bold green]" if da else "[dim](none)[/dim]"
    console.print()
    console.print(
        Panel(
            f"[bold]Default agent:[/bold]  {da_display}\n"
            f"[bold]Default model:[/bold] {config['default_model']}\n"
            f"[bold]Small model:[/bold]  {config['small_model']}",
            title="[bold]Global Config[/bold]",
            border_style="blue",
        )
    )
    console.print()

    # Agent table
    table = Table(
        title="[bold]OpenCode Agents[/bold]",
        box=box.ROUNDED,
        header_style="bold cyan",
        title_style="bold white",
        border_style="blue",
    )

    table.add_column("Agent", style="bold yellow", no_wrap=True)
    table.add_column("Mode", style="cyan")
    table.add_column("Model", style="green")
    table.add_column("Allowed Tools", style="white", max_width=80)

    sorted_names = sorted(agents.keys())

    for name in sorted_names:
        a = agents[name]
        model = a.get("model", "") or "—"

        # Append variant if set
        variant = a.get("variant", "")
        if variant:
            model = f"{model}  [dim](variant: {variant})[/dim]"

        # Build tools column
        perms = a.get("permissions", {})

        tools_allowed = []
        tools_ask = []
        tools_denied = []

        for key, val in sorted(perms.items()):
            if isinstance(val, str):
                if val == "allow":
                    tools_allowed.append(key)
                elif val == "deny":
                    tools_denied.append(key)
                elif val == "ask":
                    tools_ask.append(key)
                else:
                    tools_allowed.append(f"{key}:{val}")
            elif isinstance(val, bool):
                if val:
                    tools_allowed.append(key)
                else:
                    tools_denied.append(key)
            elif isinstance(val, dict):
                sub_allowed = []
                sub_ask = []
                sub_denied = []
                for sk, sv in sorted(val.items()):
                    if isinstance(sv, str):
                        if sv == "allow":
                            sub_allowed.append(sk)
                        elif sv == "deny":
                            sub_denied.append(sk)
                        elif sv == "ask":
                            sub_ask.append(sk)
                    elif isinstance(sv, bool):
                        if sv:
                            sub_allowed.append(sk)
                        else:
                            sub_denied.append(sk)
                if sub_allowed:
                    tools_allowed.append(f"{key}({', '.join(sub_allowed)})")
                if sub_ask:
                    tools_ask.append(f"{key}({', '.join(sub_ask)})")
                if sub_denied:
                    tools_denied.append(f"{key}({', '.join(sub_denied)})")

        tool_text = Text()
        first = True
        if tools_allowed:
            tool_text.append(", ".join(tools_allowed), style="green")
            first = False
        if tools_ask:
            if not first:
                tool_text.append(" | ", style="dim")
            tool_text.append(", ".join(tools_ask), style="yellow")
            first = False
        if tools_denied:
            if not first:
                tool_text.append(" | ", style="dim")
            tool_text.append(", ".join(tools_denied), style="red")

        if not tool_text:
            tool_text = Text("(no permissions defined)", style="dim")

        mode = a.get("mode", "all")
        mode_style = "bold green" if mode == "primary" else "white"

        table.add_row(name, Text(mode, style=mode_style), model, tool_text)

    console.print(table)
    console.print()

    # Summary footer
    num_primary = sum(1 for a in agents.values() if a.get("mode") == "primary")
    num_all = len(agents)
    num_explore = sum(1 for a in agents.values() if "explore" in a.get("description", "").lower() or "read-only" in a.get("description", "").lower())
    unique_models = set(a.get("model", "") for a in agents.values() if a.get("model"))
    summary = (
        f"[bold]{num_all}[/bold] agents total  •  "
        f"[bold green]{num_primary}[/bold green] primary  •  "
        f"[bold]{len(unique_models)}[/bold] unique models"
    )
    console.print(Panel(summary, border_style="dim"))
    console.print()

    # Legend
    legend = Columns(
        [
            Text("■ allow", style="green"),
            Text("■ ask (user confirm)", style="yellow"),
            Text("■ deny", style="red"),
        ],
        padding=(0, 2),
    )
    console.print(Panel(legend, title="Legend", border_style="dim"))
    console.print()


if __name__ == "__main__":
    main()
