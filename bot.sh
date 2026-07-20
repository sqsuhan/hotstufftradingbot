#!/usr/bin/env bash
# hotstufftradingbot manager — same idea as lightertradingbot bot.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
PID_FILE="$ROOT/bot.pid"
LOG_FILE="$ROOT/bot.log"
ENV_FILE="$ROOT/.env"
DIST_ENTRY="$ROOT/dist/index.js"

info() { echo "$*"; }
ok() { echo "OK: $*"; }
err() { echo "ERR: $*" >&2; }

is_running() {
  [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null
}

cmd_start() {
  [[ -f "$ENV_FILE" ]] || { err "Missing .env — copy .env.example and set PRIVATE_KEY"; exit 1; }
  [[ -f "$DIST_ENTRY" ]] || npm run build
  if is_running; then
    ok "already running pid=$(cat "$PID_FILE")"
    return 0
  fi
  nohup node "$DIST_ENTRY" >>"$LOG_FILE" 2>&1 &
  echo $! >"$PID_FILE"
  ok "started pid=$(cat "$PID_FILE") log=$LOG_FILE"
}

cmd_stop() {
  if is_running; then
    kill "$(cat "$PID_FILE")" 2>/dev/null || true
    rm -f "$PID_FILE"
    ok "stopped"
  else
    info "not running"
    rm -f "$PID_FILE"
  fi
}

cmd_status() {
  if is_running; then
    ok "running pid=$(cat "$PID_FILE")"
  else
    info "stopped"
  fi
  [[ -f "$ENV_FILE" ]] && grep -E '^(DRY_RUN|HOTSTUFF|TARGET_|LEVERAGE|TARGET_POSITION)' "$ENV_FILE" | sed 's/PRIVATE_KEY=.*/PRIVATE_KEY=***/' || true
}

cmd_logs() { tail -n "${1:-80}" "$LOG_FILE" 2>/dev/null || info "no log yet"; }

cmd_install() {
  npm install
  npm run build
  [[ -f "$ENV_FILE" ]] || cp .env.example .env
  ok "installed — edit .env then: ./bot.sh start"
}

case "${1:-}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; cmd_start ;;
  status) cmd_status ;;
  logs) cmd_logs "${2:-80}" ;;
  install) cmd_install ;;
  *)
    echo "Usage: $0 {install|start|stop|restart|status|logs}"
    echo "  Mainnet ICT bot for Hotstuff (like lightertradingbot)"
    echo "  Default DRY_RUN=true — set DRY_RUN=false only when ready for live orders"
    ;;
esac
