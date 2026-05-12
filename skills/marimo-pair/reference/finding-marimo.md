# Finding and Invoking marimo

Only servers started with `--no-token` register in the local server registry
and are auto-discoverable — starting without a token makes discovery easier.
If a server has a token, set the `MARIMO_TOKEN` environment variable before
calling the execute script (avoids leaking the token in process listings).

```sh
marimo edit notebook.py --no-token [--sandbox]
```

How you invoke `marimo` depends on context — find the right way to run it.

## Inside a Python project

If there's a `pyproject.toml` in cwd or a parent directory, check that marimo
is actually in the dependencies before using the project's runner. Look for
`marimo` in:

- `[project.dependencies]`
- `[project.optional-dependencies]` or `[dependency-groups]` (dev deps)
- `[tool.pixi.dependencies]`
- The project's `.venv` (`uv pip show marimo` or check `.venv/bin/marimo`)

If marimo is in a named dependency group (not the default), you need to
specify it:

```sh
# marimo is in [dependency-groups] → "notebooks" group
uv run --group notebooks marimo edit notebook.py --no-token
```

Once you know marimo is available, use whatever CLI runner the project uses:

```sh
# uv-managed project
uv run marimo edit notebook.py --no-token
```

Skip `--sandbox` here — the project already manages dependencies.

If `pyproject.toml` exists but marimo is **not** in the deps, treat this as
"outside a project" (see below).

## Outside a Python project

Prefer `--sandbox`. Sandbox mode creates an isolated environment for the
notebook and writes dependencies into the script itself as inline PEP 723
metadata — so the notebook stays self-contained and reproducible.

```sh
# With uv available (preferred)
uvx marimo@latest edit notebook.py --no-token --sandbox
```

## Global marimo install

If marimo is installed globally, check the version — code mode shipped in
v0.21.1. If the installed version is older, prompt the user to upgrade before
proceeding.

## Agent / automation use (background server)

When an opencode agent needs to start a marimo server for the `marimo-pair`
skill, use the bundled lifecycle scripts. They handle backgrounding, pidfile
tracking, port collision detection, and clean diagnostics:

```sh
# Start a server in the background (survives the bash call ending)
start-server.sh --port 10000 --host 0.0.0.0 --notebook analysis.py

# Stop it precisely by port
stop-server.sh --port 10000
```

What the start script does:
- Auto-detects the right marimo invocation (`uv run`, `uvx`, or global)
- Uses `nohup` + `&` so the process survives the invoking shell exiting
- Writes a deterministic pidfile (`/tmp/marimo-<PORT>.pid`) for precise cleanup
- Captures all output to a logfile (`/tmp/marimo-<PORT>.log`)
- Verifies the process actually bound to the port before reporting success
- Prevents double-starting on the same port

What the stop script does:
- Reads the pidfile for the given port
- Sends SIGTERM and waits up to 5 seconds for graceful exit
- Falls back to SIGKILL if necessary
- Removes the pidfile and logfile

Use `--host 0.0.0.0` only when you need remote access (e.g. Tailscale).
Default host is `127.0.0.1`.

## Nothing found

If no project marimo, no `uv`/`uvx`, and no global `marimo` on PATH, tell the
user to install `uv` (<https://docs.astral.sh/uv/getting-started/installation/>).
