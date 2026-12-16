#!/usr/bin/env bash
# Start the Vite dev server, reachable over Tailscale only (bound to the 100.x address).
# Usage: ./run-dev.sh [port]   (default 5173; override: PORT=5180 ./run-dev.sh)
set -euo pipefail
cd "$(dirname "$0")"

git pull --rebase --autostash

PORT="${1:-${PORT:-5173}}"
HOST="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
if [ -z "$HOST" ]; then
  echo "Tailscale IP not found; falling back to localhost only" >&2
  HOST=127.0.0.1
fi

# Stop a previous dev server of this project that still holds the port.
for pid in $(ss -ltnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
  if [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$PWD" ]; then
    echo "Stopping previous dev server (pid $pid) on port $PORT"
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 25); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -9 "$pid" 2>/dev/null || true
  else
    echo "Port $PORT is used by another program (pid $pid); not touching it." >&2
  fi
done

[ -d node_modules ] || npm install

echo "Dev server: http://$HOST:$PORT/"
exec npx vite --host "$HOST" --port "$PORT" --strictPort
