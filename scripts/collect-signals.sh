#!/usr/bin/env bash
# GOATX routine signal collection: full chain -> TP/SL outcome update.
# Public OKX data only. Prints one compact summary line per stage; full
# module output goes to data/snapshots/collect.log (rotated by truncation).
set -u
cd "$(dirname "$0")/.." || exit 1
mkdir -p data/snapshots
LOG=data/snapshots/collect.log
: > "$LOG"
fail=0
stage() {
  local name="$1"; shift
  local start=$SECONDS
  if timeout 1800 node "$@" >>"$LOG" 2>&1; then
    echo "OK   $name $((SECONDS-start))s"
  else
    echo "FAIL $name $((SECONDS-start))s (see $LOG)"
    fail=1
  fi
}
stage discovery        src/scanner/discovery.js
stage volume-radar     src/scanner/volume-intelligence.js
stage coordinator      src/scanner/candidate-coordinator.js
stage trade-flow       src/orderflow/trade-flow.js
stage cvd              src/orderflow/cvd-absorption.js
stage orderbook        src/orderflow/orderbook-intelligence.js
stage persistence      src/orderflow/orderbook-persistence.js
stage confluence       src/signals/market-confluence.js
stage signal-engine    src/signals/signal-engine.js
stage signal-intel     src/signals/signal-intelligence.js
stage tpsl-collector   src/backtest/tpsl-collector.js
echo "--- latest signals ---"
tail -n 1 data/snapshots/signal-events.jsonl 2>/dev/null | python3 -c "
import json,sys
try:
    d=json.load(sys.stdin); print('counts', d.get('counts'))
    for r in d.get('results',[]):
        if r['decision'] in ('BUY WATCH','SELL WATCH'):
            print(r['symbol'], r['decision'], r.get('signalTier'), 'entry', r.get('entryPrice'), 'TP', r.get('tp1'), 'SL', r.get('stopLoss'))
except Exception as e: print('no signal batch:', e)"
echo "--- tpsl outcomes tail ---"
grep -c '"type":"OUTCOME"' data/snapshots/tpsl-outcomes.jsonl 2>/dev/null || true
tail -n 5 data/snapshots/tpsl-outcomes.jsonl 2>/dev/null
exit $fail
