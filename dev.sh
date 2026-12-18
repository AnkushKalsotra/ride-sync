#!/usr/bin/env bash
# Start everything for local development:
#   1. Postgres in Docker (port 5433)
#   2. the backend, in the background (port 3000), logs prefixed with [server]
#   3. Metro / Expo, in the foreground (port 8081): QR code, press r to reload
# Ctrl+C stops the backend and Metro. The database keeps running (stop it: ./dev.sh stop-db).
#
# Usage:
#   ./dev.sh            start everything
#   ./dev.sh --clear    same, and clear Metro's cache (after installing packages)
#   ./dev.sh --tunnel   same, with an Expo tunnel (phone on a different network)
#   ./dev.sh stop-db    stop the database container

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$ROOT/server"
APP="$ROOT/app"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✔\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✖\033[0m %s\n' "$*" >&2; exit 1; }

port_in_use() { ss -ltn 2>/dev/null | grep -qE "[:.]$1\b"; }

if [[ "${1:-}" == "stop-db" ]]; then
  (cd "$SERVER" && docker compose down)
  exit 0
fi

EXPO_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --clear | --tunnel) EXPO_ARGS+=("$arg") ;;
    *) fail "Unknown option: $arg (use --clear, --tunnel or stop-db)" ;;
  esac
done

# --- Checks -----------------------------------------------------------------
bold "Checking tools"
command -v node >/dev/null || fail "Node is not installed."
command -v docker >/dev/null || fail "Docker is not installed."
docker info >/dev/null 2>&1 || fail "Docker is not running (or needs sudo). Start Docker and try again."
ok "node $(node -v), docker running"

for dir in "$SERVER" "$APP"; do
  if [[ ! -d "$dir/node_modules" ]]; then
    warn "Installing packages in ${dir#"$ROOT"/} (first run)…"
    (cd "$dir" && npm install --no-fund --no-audit)
  fi
done
ok "packages installed"

if [[ ! -f "$SERVER/.env" ]]; then
  cp "$SERVER/.env.example" "$SERVER/.env"
  warn "Created server/.env from .env.example."
fi
if grep -qE '^MAPBOX_TOKEN=.+' "$SERVER/.env"; then
  ok "Mapbox token set"
else
  warn "MAPBOX_TOKEN is empty in server/.env: place search and routes won't work."
fi

# --- 1. Database ------------------------------------------------------------
bold "Starting database"
(cd "$SERVER" && docker compose up -d --wait >/dev/null) || fail "Database didn't start. Run: cd server && docker compose logs db"
ok "Postgres ready on port 5433"

# --- 2. Backend -------------------------------------------------------------
bold "Starting backend"
SERVER_PID=""
if port_in_use 3000; then
  if curl -sf -m 2 http://localhost:3000/health >/dev/null; then
    warn "A RideSync backend is already running on port 3000; using it (its logs aren't shown here)."
  else
    fail "Port 3000 is used by another program. Stop it, or set PORT in server/.env."
  fi
else
  # setsid gives the backend its own process group, so cleanup can stop it and its children.
  setsid bash -c "cd '$SERVER' && exec npm run dev 2>&1 | sed -u 's/^/[server] /'" &
  SERVER_PID=$!

  for _ in $(seq 1 30); do
    curl -sf -m 1 http://localhost:3000/health >/dev/null && break
    kill -0 "$SERVER_PID" 2>/dev/null || fail "Backend exited during startup (see [server] lines above)."
    sleep 0.5
  done
  curl -sf -m 1 http://localhost:3000/health >/dev/null || fail "Backend didn't answer on port 3000."
  ok "Backend ready on http://localhost:3000"
fi

cleanup() {
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    echo
    bold "Stopping backend"
    kill -- "-$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  echo "Database still running (stop it with: ./dev.sh stop-db)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# --- 3. App (Metro) ---------------------------------------------------------
bold "Starting app"
port_in_use 8081 && fail "Port 8081 is in use: Metro is probably already running in another terminal."

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
ok "Phone and computer on the same Wi-Fi; computer is ${LAN_IP:-unknown}"
echo

cd "$APP"
npx expo start "${EXPO_ARGS[@]}"
