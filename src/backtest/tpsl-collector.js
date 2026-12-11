"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateTpSl = evaluateTpSl;
const okx_client_1 = require("../okx-client");
const risk_levels_1 = require("../signals/risk-levels");
const promises_1 = require("node:fs/promises");
const theme_1 = require("../ui/theme");
// TP/SL outcome measurement (user decision 2026-12-11): a signal is judged
// by which level is hit first, not by minute horizons.
// WIN = TP1 hit before SL, LOSS = SL hit before TP1, OPEN = neither yet.
// Same 1m candle touching both = LOSS (conservative; intra-candle order is
// unknowable from OHLC) and flagged ambiguous.
// Candles start from the first full 1m candle AFTER the entry minute, so
// pre-entry price action inside the entry candle cannot fake a hit.
const SIGNAL_EVENTS = "data/snapshots/signal-events.jsonl";
const SIGNAL_INTEL = "data/snapshots/signal-intelligence.jsonl";
const OUTPUT = "data/snapshots/tpsl-outcomes.jsonl";
const MAX_PAGES = 12; // 12 x 300 1m candles ~= 60h of lookback per signal
// Pure evaluator, exported for the synthetic self-test.
function evaluateTpSl(direction, tp, sl, candles) {
    for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        const tpHit = direction === "LONG" ? c.high >= tp : c.low <= tp;
        const slHit = direction === "LONG" ? c.low <= sl : c.high >= sl;
        if (tpHit && slHit) {
            return { status: "LOSS", hitAt: c.openTime, hitPrice: sl, ambiguous: true, candlesChecked: i + 1 };
        }
        if (tpHit)
            return { status: "WIN", hitAt: c.openTime, hitPrice: tp, ambiguous: false, candlesChecked: i + 1 };
        if (slHit)
            return { status: "LOSS", hitAt: c.openTime, hitPrice: sl, ambiguous: false, candlesChecked: i + 1 };
    }
    return { status: "OPEN", hitAt: null, hitPrice: null, ambiguous: false, candlesChecked: candles.length };
}
async function readRows(file) {
    try {
        const raw = await (0, promises_1.readFile)(file, "utf8");
        return raw.split("\n").filter(Boolean).map(l => JSON.parse(l));
    }
    catch {
        return [];
    }
}
// 1m candles from first full minute after entry until now, paged backwards.
async function candlesSince(symbol, entryTime) {
    const start = Math.floor(entryTime / 60000) * 60000 + 60000;
    const byTime = new Map();
    let endTime = undefined;
    let reachedEntry = false;
    for (let page = 0; page < MAX_PAGES; page++) {
        const rows = await (0, okx_client_1.getKlines)(symbol, "1m", { endTime, limit: 300 }).catch(() => []);
        if (!rows.length)
            break;
        for (const r of rows) {
            if (r[0] >= start)
                byTime.set(r[0], { openTime: r[0], high: r[2], low: r[3], close: r[4] });
        }
        const oldest = rows[0][0];
        if (oldest <= start) {
            reachedEntry = true;
            break;
        }
        endTime = oldest - 1;
    }
    return { candles: [...byTime.values()].sort((a, b) => a.openTime - b.openTime), reachedEntry };
}
// Backfill TP/SL for engine signals recorded before the engine emitted
// levels: same formula, ATR/support from 5m candles strictly before entry.
async function backfillLevels(symbol, direction, entry, entryTime) {
    const rows = await (0, okx_client_1.getKlines)(symbol, "5m", { endTime: entryTime, limit: 30 }).catch(() => []);
    const klines = rows
        .filter(r => r[0] + 5 * 60000 <= entryTime)
        .map(r => ({ high: r[2], low: r[3], close: r[4] }));
    return (0, risk_levels_1.computeRiskLevels)(direction, entry, klines);
}
async function collectSignals() {
    const signals = [];
    for (const ev of await readRows(SIGNAL_EVENTS)) {
        if (ev.type !== "SIGNAL_BATCH" || !Array.isArray(ev.results))
            continue;
        for (const r of ev.results) {
            if (r.decision !== "BUY WATCH" && r.decision !== "SELL WATCH")
                continue;
            if (!Number.isFinite(r.entryPrice) || !Number.isFinite(r.entryObservedAt))
                continue;
            const direction = r.decision === "BUY WATCH" ? "LONG" : "SHORT";
            let levels = { stopLoss: r.stopLoss ?? null, tp1: r.tp1 ?? null, tp2: r.tp2 ?? null, tp3: r.tp3 ?? null };
            let tpSlSource = "SIGNAL_ENGINE";
            if (!Number.isFinite(levels.tp1) || !Number.isFinite(levels.stopLoss)) {
                levels = await backfillLevels(r.symbol, direction, r.entryPrice, r.entryObservedAt);
                tpSlSource = "BACKFILLED_PRE_ENTRY_ATR";
            }
            if (!Number.isFinite(levels.tp1) || !Number.isFinite(levels.stopLoss))
                continue;
            signals.push({
                type: "SIGNAL", id: `${ev.id}:${r.symbol}`, source: "signal-engine",
                symbol: r.symbol, direction, decision: r.decision, signalTier: r.signalTier,
                score: r.confluenceScore, dataQuality: r.dataQuality,
                entryPrice: r.entryPrice, entryTime: r.entryObservedAt,
                ...levels, tpSlSource
            });
        }
    }
    for (const snap of await readRows(SIGNAL_INTEL)) {
        for (const s of snap.signals || []) {
            const rm = s.riskManagement || {};
            const entry = s.entry?.idealPrice;
            if (!Number.isFinite(entry) || !Number.isFinite(rm.tp1) || !Number.isFinite(rm.stopLoss))
                continue;
            if (s.direction !== "LONG" && s.direction !== "SHORT")
                continue;
            signals.push({
                type: "SIGNAL", id: `SI:${s.timestamp}:${s.symbol}`, source: "signal-intelligence",
                symbol: s.symbol, direction: s.direction, decision: s.direction,
                signalTier: s.signalStatus?.status, score: s.signalStatus?.confidence,
                dataQuality: s.dataQuality?.confluence,
                entryPrice: entry, entryTime: s.timestamp,
                stopLoss: rm.stopLoss, tp1: rm.tp1, tp2: rm.tp2, tp3: rm.tp3,
                tpSlSource: "SIGNAL_INTELLIGENCE"
            });
        }
    }
    return signals;
}
async function main() {
    await (0, promises_1.mkdir)("data/snapshots", { recursive: true });
    const existing = await readRows(OUTPUT);
    const knownSignals = new Set(existing.filter(x => x.type === "SIGNAL").map(x => x.id));
    const lastStatus = new Map();
    for (const x of existing)
        if (x.type === "OUTCOME")
            lastStatus.set(x.id, x.status);
    const signals = await collectSignals();
    const additions = [];
    const summary = [];
    for (const sig of signals) {
        if (!knownSignals.has(sig.id))
            additions.push(sig);
        if (lastStatus.get(sig.id) === "WIN" || lastStatus.get(sig.id) === "LOSS") {
            summary.push({ ...sig, status: lastStatus.get(sig.id), note: "already closed" });
            continue;
        }
        const { candles, reachedEntry } = await candlesSince(sig.symbol, sig.entryTime);
        if (!reachedEntry && candles.length && candles[0].openTime > sig.entryTime + 60000) {
            summary.push({ ...sig, status: "UNKNOWN_DATA_GAP", note: "1m candles do not reach entry" });
            continue;
        }
        const result = evaluateTpSl(sig.direction, sig.tp1, sig.stopLoss, candles);
        summary.push({ ...sig, ...result });
        if (lastStatus.get(sig.id) !== result.status) {
            additions.push({
                type: "OUTCOME", id: sig.id, symbol: sig.symbol, direction: sig.direction,
                status: result.status, ambiguous: result.ambiguous,
                entryPrice: sig.entryPrice, tp1: sig.tp1, stopLoss: sig.stopLoss,
                hitAt: result.hitAt ? new Date(result.hitAt).toISOString() : null,
                minutesToHit: result.hitAt ? Math.round((result.hitAt - sig.entryTime) / 60000) : null,
                candlesChecked: result.candlesChecked,
                observedAt: new Date().toISOString()
            });
        }
    }
    if (additions.length) {
        await (0, promises_1.appendFile)(OUTPUT, additions.map(x => JSON.stringify(x)).join("\n") + "\n");
    }
    console.log("\n" + (0, theme_1.moduleHeader)("GOATX TP/SL OUTCOME COLLECTOR", "Menang = TP kena duluan · Kalah = SL kena duluan"));
    for (const s of summary) {
        const color = s.status === "WIN" ? theme_1.green : s.status === "LOSS" ? theme_1.red : theme_1.yellow;
        console.log(`${s.symbol.padEnd(12)} ${s.direction.padEnd(5)} entry ${s.entryPrice} TP ${s.tp1} SL ${s.stopLoss} ` +
            color(s.status) +
            (s.hitAt ? (0, theme_1.dim)(` (${Math.round((s.hitAt - s.entryTime) / 60000)}m)`) : "") +
            (s.ambiguous ? (0, theme_1.yellow)(" ambiguous-same-candle") : "") +
            (0, theme_1.dim)(` [${s.source}/${s.tpSlSource}]`));
    }
    const wins = summary.filter(s => s.status === "WIN").length;
    const losses = summary.filter(s => s.status === "LOSS").length;
    const open = summary.filter(s => s.status === "OPEN").length;
    console.log((0, theme_1.dim)("Signals:") + ` ${summary.length} · WIN ${wins} · LOSS ${losses} · OPEN ${open}`);
    console.log((0, theme_1.dim)("Saved:") + " " + OUTPUT);
    console.log("Status: TP/SL OBSERVATION — NOT A TRADE SIGNAL");
}
if (require.main === module) {
    main().catch(error => {
        console.error("TPSL COLLECTOR ERROR:", error.message);
        process.exitCode = 1;
    });
}
//# sourceMappingURL=tpsl-collector.js.map