#!/usr/bin/env bash
# J.A.R.V.I.S. 5.0 launcher for macOS / Linux.
# Same commands as scripts/jarvis.ps1 on Windows:
#   jarvis            start (build if needed) and open the browser
#   jarvis 5.0        the same command; a bare version token is ignored
#   jarvis status|stop|restart|logs|open|token|build
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="$ROOT/data"
LOG_DIR="$DATA_DIR/logs"
PID_FILE="$DATA_DIR/jarvis.pid"
ENTRY="$ROOT/dist/server/src/server/index.js"

port_from_env_file() {
  local p=""
  if [ -f "$ROOT/.env" ]; then
    p="$(sed -n 's/^[[:space:]]*JARVIS_PORT[[:space:]]*=[[:space:]]*\([0-9]\{1,\}\).*/\1/p' "$ROOT/.env" | tail -1)"
  fi
  echo "${p:-4173}"
}

PORT="${JARVIS_PORT:-$(port_from_env_file)}"
BASE="http://127.0.0.1:$PORT"
API="$BASE/api"

healthy() { curl -fsS --max-time 2 "$API/health" >/dev/null 2>&1; }

owner_token() { [ -f "$DATA_DIR/token.txt" ] && tr -d '\n' <"$DATA_DIR/token.txt" || true; }

brain_line() {
  local token; token="$(owner_token)"
  if [ -z "$token" ]; then echo "brain: owner token not generated yet"; return; fi
  curl -fsS --max-time 5 -H "authorization: Bearer $token" "$API/orchestration" 2>/dev/null |
    node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const o=JSON.parse(d);console.log('brain: '+o.brain.mainModel+' ('+(o.brain.configured?'configured':'CONFIGURATION_REQUIRED')+')  voice: '+o.routing[2].modelId)}catch{console.log('brain: status unavailable')}})" 2>/dev/null ||
    echo "brain: status unavailable"
}

# Build-if-stale, old-instance shutdown and the post-start verification all live in
# scripts/jarvis.mjs, so this wrapper and the Windows one cannot drift apart.
launcher() {
  ( cd "$ROOT" && node scripts/jarvis.mjs "$@" )
}

open_browser() {
  if [ "${JARVIS_NO_BROWSER:-0}" = "1" ]; then
    echo "Open $BASE in your browser."
    return
  fi
  if command -v xdg-open >/dev/null 2>&1; then
    ( xdg-open "$BASE" >/dev/null 2>&1 </dev/null & ) 
  elif command -v open >/dev/null 2>&1; then
    ( open "$BASE" >/dev/null 2>&1 </dev/null & )
  else
    echo "Open $BASE in your browser."
  fi
}

pairing() {
  echo ""
  echo "  J.A.R.V.I.S. 5.0 is running at $BASE"
  local t; t="$(owner_token)"
  [ -n "$t" ] && echo "  Owner token (paste once to pair the browser): $t"
  echo "  $(brain_line)"
  echo ""
}

start_jarvis() {
  # Always: rebuild if the source moved, stop the previous instance, start the current build.
  if ! launcher --background; then
    echo "The launcher refused to start (see the message above)." >&2
    return 1
  fi
  pairing
  open_browser
  return 0
}

start_jarvis_direct() {
  if healthy; then
    echo "Already running."
    pairing
    open_browser
    return 0
  fi
  mkdir -p "$LOG_DIR"
  local stamp out err
  stamp="$(date +%Y%m%d-%H%M%S)"
  out="$LOG_DIR/server-$stamp.log"
  err="$LOG_DIR/server-$stamp.err.log"
  echo "Starting J.A.R.V.I.S. 5.0 on port $PORT..."
  # Launch fully detached and record the *server* pid (not a wrapper), so stop
  # always targets the right process.
  ( cd "$ROOT" && exec env JARVIS_PORT="$PORT" node dist/server/src/server/index.js ) >"$out" 2>"$err" </dev/null &
  echo $! >"$PID_FILE"
  local deadline=$(( $(date +%s) + 60 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    sleep 0.4
    if healthy; then
      echo "Started (pid $(cat "$PID_FILE" 2>/dev/null)). Logs: $out"
      pairing
      open_browser
      return 0
    fi
    if ! kill -0 "$(cat "$PID_FILE" 2>/dev/null || echo 0)" 2>/dev/null; then
      echo "The server exited immediately. Last log lines:" >&2
      tail -20 "$out" "$err" 2>/dev/null >&2
      return 1
    fi
  done
  echo "/api/health did not answer within 60 seconds. Last log lines:" >&2
  tail -20 "$out" 2>/dev/null >&2
  return 1
}

stop_jarvis() {
  local pid=""
  if [ -f "$PID_FILE" ]; then pid="$(tr -d '\n' <"$PID_FILE")"; fi
  if ! healthy && [ -z "$pid" ]; then
    echo "Nothing is listening; J.A.R.V.I.S. does not appear to be running."
    return 0
  fi
  [ -n "$pid" ] && kill "$pid" 2>/dev/null && sleep 1 && kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
  rm -f "$PID_FILE"
  echo "Stopped${pid:+ pid $pid}."
}

status_jarvis() {
  if healthy; then
    echo "RUNNING at $BASE (pid $(cat "$PID_FILE" 2>/dev/null || echo '?'))"
    echo "  $(brain_line)"
    ls -1t "$LOG_DIR"/server-*.log 2>/dev/null | grep -v '\.err\.log$' | head -1 | sed 's/^/  log: /'
  else
    echo "NOT RUNNING"
    echo "  start it with: jarvis"
  fi
}

show_logs() {
  local log
  log="$(ls -1t "$LOG_DIR"/server-*.log 2>/dev/null | grep -v '\.err\.log$' | head -1)"
  if [ -z "$log" ]; then echo "No logs yet."; return; fi
  echo "=== $log (last 60 lines) ==="
  tail -60 "$log"
}

case "${1:-start}" in
  5|5.0|5.0.1) start_jarvis ;;
  start|run|up) start_jarvis ;;
  stop|down) launcher --stop ;;
  restart) launcher --background --restart ;;
  status) launcher --status ;;
  logs) show_logs ;;
  open) if healthy; then open_browser; echo "Opened $BASE"; else echo "Not running. Use: jarvis"; fi ;;
  token) owner_token; echo ;;
  build) launcher --build-only --force ;;
  help|-h|--help)
    echo "J.A.R.V.I.S. 5.0 launcher"
    echo "  jarvis              start, then open the browser"
    echo "  jarvis 5.0          same (a bare version token is ignored)"
    echo "  jarvis start|stop|restart|status|logs|open|token|build"
    ;;
  *) echo "Unknown command: $1"; echo "Try: jarvis help"; exit 1 ;;
esac
