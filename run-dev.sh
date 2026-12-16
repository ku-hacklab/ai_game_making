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

[ -d node_modules ] || npm install

echo "Dev server: http://$HOST:$PORT/"
exec npx vite --host "$HOST" --port "$PORT" --strictPort
