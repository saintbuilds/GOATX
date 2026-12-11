#!/usr/bin/env bash
# Usage: goatx-loop-ctl.sh start|stop|status|tail
# NOTE: no systemd/cron on this VM, so the loop does NOT survive a VM
# replacement/reboot. After any restart, run: goatx-loop-ctl.sh start
set -u
cd "$(dirname "$0")/.." || exit 1
PIDFILE=data/snapshots/goatx-loop.pid
LOG=data/snapshots/loop.log
pid() { [ -f "$PIDFILE" ] && cat "$PIDFILE" || true; }
alive() { local p; p=$(pid); [ -n "$p" ] && kill -0 "$p" 2>/dev/null; }
case "${1:-status}" in
  start)
    if alive; then echo "already running pid $(pid)"; exit 0; fi
    nohup bash scripts/goatx-loop.sh >/dev/null 2>&1 &
    sleep 2
    if alive; then echo "started pid $(pid)"; else echo "FAILED to start, see $LOG"; exit 1; fi
    ;;
  stop)
    if alive; then
      # kill loop shell and its current round children
      pkill -TERM -P "$(pid)" 2>/dev/null; kill -TERM "$(pid)" 2>/dev/null
      sleep 2; pkill -KILL -P "$(pid)" 2>/dev/null; kill -KILL "$(pid)" 2>/dev/null
      echo "stopped"
    else echo "not running"; fi
    rm -f "$PIDFILE"
    ;;
  status)
    if alive; then echo "running pid $(pid)"; else echo "not running"; fi
    tail -n 5 "$LOG" 2>/dev/null
    ;;
  tail) tail -n 50 "$LOG" ;;
  *) echo "usage: $0 start|stop|status|tail"; exit 1 ;;
esac
