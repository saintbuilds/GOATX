#!/usr/bin/env bash
# GOATX continuous loop: scan chain back-to-back, forever, no agent involved.
# Each round ~40 min on this server (proxy latency), then a short pause.
# Rate-limit aware: a round that hits OKX 429/50011 backs off 15 min.
# Logs: data/snapshots/loop.log (round summaries), collect.log (module output).
set -u
cd "$(dirname "$0")/.." || exit 1
mkdir -p data/snapshots
LOG=data/snapshots/loop.log
exec 9>data/snapshots/goatx-loop.lock
if ! flock -n 9; then echo "loop already running" >>"$LOG"; exit 0; fi
echo $$ > data/snapshots/goatx-loop.pid
round=0
while true; do
  round=$((round+1))
  echo "[$(date '+%F %T %Z')] round $round start" >>"$LOG"
  start=$SECONDS
  if bash scripts/collect-signals.sh >>"$LOG" 2>&1; then
    echo "[$(date '+%F %T %Z')] round $round done $((SECONDS-start))s" >>"$LOG"
    sleep 120
  else
    echo "[$(date '+%F %T %Z')] round $round FAILED $((SECONDS-start))s" >>"$LOG"
    if grep -qiE '429|50011|rate limit' data/snapshots/collect.log; then
      echo "[$(date '+%F %T %Z')] rate limit seen, backing off 900s" >>"$LOG"
      sleep 900
    else
      sleep 300
    fi
  fi
  # keep loop.log bounded (~5 MB)
  if [ "$(stat -c%s "$LOG" 2>/dev/null || echo 0)" -gt 5242880 ]; then
    tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
  fi
done
