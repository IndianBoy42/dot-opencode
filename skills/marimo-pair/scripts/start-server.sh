#!/usr/bin/env bash
# Start a marimo server in the background with reliable lifecycle tracking.
# Designed for agent / automation use: survives the invoking shell exiting,
# does not hang the session, and writes a pidfile for precise cleanup.
#
# Usage:
#   start-server.sh [--port PORT] [--host HOST] [--notebook FILE] [--sandbox]
#
# Defaults:
#   port:     2718
#   host:     127.0.0.1
#   notebook: notebook.py (created if it does not exist)
#
# Examples:
#   start-server.sh                                    # defaults
#   start-server.sh --port 10000 --host 0.0.0.0        # accessible remotely
#   start-server.sh --notebook analysis.py --sandbox   # isolated deps
#
# Cleanup:
#   stop-server.sh --port <PORT>   # or kill the PID written to the pidfile
set -euo pipefail

port="2718"
host="127.0.0.1"
notebook="notebook.py"
sandbox=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port)     port="$2"; shift 2 ;;
    --host)     host="$2"; shift 2 ;;
    --notebook) notebook="$2"; shift 2 ;;
    --sandbox)  sandbox="--sandbox"; shift ;;
    -*)         echo "Unknown option: $1" >&2; exit 1 ;;
    *)          echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

# ------------------------------------------------------------------
# Determine the correct marimo invocation
# ------------------------------------------------------------------

invoke=""

# 1. Project-managed marimo (uv)
if command -v uv &>/dev/null && [[ -f "pyproject.toml" ]]; then
  if grep -q 'marimo' pyproject.toml 2>/dev/null; then
    invoke="uv run marimo"
  fi
fi

# 2. uv tool runner (outside a project)
if [[ -z "$invoke" ]] && command -v uvx &>/dev/null; then
  invoke="uvx marimo@latest"
fi

# 3. Global marimo on PATH
if [[ -z "$invoke" ]] && command -v marimo &>/dev/null; then
  invoke="marimo"
fi

if [[ -z "$invoke" ]]; then
  echo "Error: marimo not found. Install uv (https://docs.astral.sh/uv) or install marimo globally." >&2
  exit 1
fi

# Verify marimo version supports code_mode (>= 0.21.1)
marimo_version=""
if command -v marimo &>/dev/null; then
  marimo_version=$(marimo --version 2>/dev/null || true)
fi
if [[ -z "$marimo_version" ]] && [[ "$invoke" == "uv run"* ]]; then
  marimo_version=$(uv run marimo --version 2>/dev/null || true)
fi
if [[ -n "$marimo_version" ]]; then
  # Extract semver major/minor for comparison
  major=$(echo "$marimo_version" | sed -E 's/^([0-9]+)\.([0-9]+)\.([0-9]+).*/\1/')
  minor=$(echo "$marimo_version" | sed -E 's/^([0-9]+)\.([0-9]+)\.([0-9]+).*/\2/')
  if [[ "$major" -lt 0 ]] || { [[ "$major" -eq 0 ]] && [[ "$minor" -lt 21 ]]; }; then
    echo "Warning: marimo $marimo_version detected. code_mode requires >= 0.21.1. Upgrade recommended." >&2
  fi
fi

# ------------------------------------------------------------------
# Pidfile / logfile paths (deterministic by port)
# ------------------------------------------------------------------

pidfile="/tmp/marimo-${port}.pid"
logfile="/tmp/marimo-${port}.log"

# Prevent double-start on the same port
if [[ -f "$pidfile" ]]; then
  old_pid=$(cat "$pidfile" 2>/dev/null || true)
  if [[ -n "$old_pid" ]] && kill -0 "$old_pid" 2>/dev/null; then
    echo "Error: marimo already running on port $port (PID $old_pid)" >&2
    echo "       Run: stop-server.sh --port $port   to stop it first." >&2
    exit 1
  else
    # Stale pidfile — clean it up before starting fresh
    rm -f "$pidfile" "$logfile"
  fi
fi

# ------------------------------------------------------------------
# Ensure the notebook file exists (marimo needs something to edit)
# ------------------------------------------------------------------

if [[ ! -f "$notebook" ]]; then
  # Create an empty marimo notebook so the server has a target
  "$invoke" edit "$notebook" --headless </dev/null >/dev/null 2>&1 || true
  if [[ ! -f "$notebook" ]]; then
    touch "$notebook"
  fi
fi

# ------------------------------------------------------------------
# Start the server
# ------------------------------------------------------------------

echo "Starting marimo server..."
echo "  notebook: $notebook"
echo "  port:     $port"
echo "  host:     $host"
echo "  invoke:   $invoke"
echo "  log:      $logfile"

# nohup: ignore SIGHUP when the calling shell exits
# &: background so this script returns immediately
# > logfile 2>&1: capture all output for later debugging
# shellcheck disable=SC2086
nohup $invoke edit "$notebook" \
  --port "$port" \
  --host "$host" \
  --headless \
  --no-token \
  $sandbox \
  > "$logfile" 2>&1 &

server_pid=$!
echo "$server_pid" > "$pidfile"

# ------------------------------------------------------------------
# Wait and verify the process actually started
# ------------------------------------------------------------------

max_wait=10
waited=0
while [[ $waited -lt $max_wait ]]; do
  if kill -0 "$server_pid" 2>/dev/null; then
    # Process is alive — now verify it bound to the port
    if command -v ss &>/dev/null; then
      if ss -tln | grep -q ":${port} "; then
        break
      fi
    elif command -v netstat &>/dev/null; then
      if netstat -tln 2>/dev/null | grep -q ":${port} "; then
        break
      fi
    else
      # No port checker available — trust the PID after a short sleep
      sleep 1
      break
    fi
  else
    # Process died immediately
    echo "Error: marimo server exited immediately. Log output:" >&2
    cat "$logfile" >&2 || true
    rm -f "$pidfile" "$logfile"
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done

if ! kill -0 "$server_pid" 2>/dev/null; then
  echo "Error: marimo server failed to start. Log output:" >&2
  cat "$logfile" >&2 || true
  rm -f "$pidfile" "$logfile"
  exit 1
fi

# ------------------------------------------------------------------
# Success
# ------------------------------------------------------------------

echo ""
echo "Marimo server started successfully."
echo "  URL:      http://${host}:${port}"
echo "  PID:      $server_pid"
echo "  Pidfile:  $pidfile"
echo "  Log:      $logfile"
echo ""
echo "Stop with:  stop-server.sh --port $port"
