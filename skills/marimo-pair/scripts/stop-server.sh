#!/usr/bin/env bash
# Stop a marimo server started by start-server.sh, cleaning up its pidfile and log.
#
# Usage:
#   stop-server.sh [--port PORT]
#
# Default port: 2718
set -euo pipefail

port="2718"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) port="$2"; shift 2 ;;
    -*)     echo "Unknown option: $1" >&2; exit 1 ;;
    *)      echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

pidfile="/tmp/marimo-${port}.pid"
logfile="/tmp/marimo-${port}.log"

if [[ ! -f "$pidfile" ]]; then
  echo "No pidfile found for port $port ($pidfile)."
  echo "If a server is still listening, find its PID manually and kill it."
  exit 0
fi

pid=$(cat "$pidfile" 2>/dev/null || true)

if [[ -z "$pid" ]]; then
  echo "Pidfile exists but is empty. Cleaning up stale files."
  rm -f "$pidfile" "$logfile"
  exit 0
fi

if kill -0 "$pid" 2>/dev/null; then
  echo "Stopping marimo server on port $port (PID $pid)..."
  kill "$pid" 2>/dev/null || true

  # Wait up to 5 seconds for graceful exit
  waited=0
  while [[ $waited -lt 5 ]]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    sleep 1
    waited=$((waited + 1))
  done

  # Force kill if still alive
  if kill -0 "$pid" 2>/dev/null; then
    echo "Server did not exit gracefully, sending SIGKILL..."
    kill -9 "$pid" 2>/dev/null || true
  fi

  echo "Stopped."
else
  echo "Process $pid was already dead."
fi

rm -f "$pidfile" "$logfile"
echo "Cleaned up pidfile and log."
