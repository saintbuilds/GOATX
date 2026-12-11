"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const okx_client_1 = require("../okx-client");
const promises_1 = require("node:fs/promises");
const market_filter_1 = require("./market-filter");
const theme_1 = require("../ui/theme");
const CONCURRENCY = 6;
const SNAPSHOT_FILE = "data/snapshots/volume-radar.jsonl";
const INTERVAL_MS = 5 * 60 * 1000;
const BASELINE_CANDLES = 20;
async function getOkxTime() {
    const before = Date.now();
    const serverTime = await (0, okx_client_1.getServerTime)();
    const after = Date.now();
    const deviceTime = Math.floor((before + after) / 2);
    return {
        serverTime,
        deviceTime,
        offset: serverTime - deviceTime
    };
}
async function getAnomaly(candidate, window) {
    try {
        const startTime = window.candleOpenTime -
            BASELINE_CANDLES * INTERVAL_MS;
        const candles = await (0, okx_client_1.getKlines)(candidate.symbol, "5m", {
            startTime,
            endTime: window.candleCloseTime,
            limit: BASELINE_CANDLES + 1
        });
        if (!Array.isArray(candles) ||
            candles.length !== BASELINE_CANDLES + 1) {
            return null;
        }
        const current = candles[candles.length - 1];
        const previous = candles.slice(0, BASELINE_CANDLES);
        if (Number(current[0]) !== window.candleOpenTime) {
            return null;
        }
        for (let i = 0; i < previous.length; i++) {
            const expectedOpen = startTime + i * INTERVAL_MS;
            if (Number(previous[i][0]) !== expectedOpen) {
                return null;
            }
        }
        const currentVolume = Number(current[7]);
        const previousVolumes = previous.map((c) => Number(c[7]));
        if (!Number.isFinite(currentVolume) ||
            previousVolumes.length !== BASELINE_CANDLES ||
            previousVolumes.some((v) => !Number.isFinite(v))) {
            return null;
        }
        const averageVolume = previousVolumes.reduce((sum, value) => sum + value, 0) / BASELINE_CANDLES;
        if (averageVolume <= 0)
            return null;
        const ratio = currentVolume / averageVolume;
        const open = Number(current[1]);
        const close = Number(current[4]);
        const priceChange = open > 0
            ? ((close - open) / open) * 100
            : 0;
        return {
            symbol: candidate.symbol,
            ratio,
            currentVolume,
            averageVolume,
            priceChange,
            quoteVolume24h: candidate.quoteVolume,
            trades24h: candidate.trades24h
        };
    }
    catch {
        return null;
    }
}
async function saveSnapshot(data) {
    await (0, promises_1.mkdir)("data/snapshots", { recursive: true });
    await (0, promises_1.appendFile)(SNAPSHOT_FILE, JSON.stringify(data) + "\n", "utf8");
}
async function main() {
    console.log("\n" + (0, theme_1.moduleHeader)("GOATX FULL MARKET RADAR V5", "FULL OKX USDT-M SWAP · 5M · BASELINE 20 CANDLES"));
    console.log("Mode: FULL OKX USDT-M SWAP");
    console.log("Time source: OKX Server Time");
    console.log("Timeframe: 5m");
    console.log("Baseline: 20 completed candles");
    console.log("Loading market universe...\n");
    try {
        const clock = await getOkxTime();
        const candleOpenTime = Math.floor(clock.serverTime / INTERVAL_MS) *
            INTERVAL_MS -
            INTERVAL_MS;
        const candleCloseTime = candleOpenTime + INTERVAL_MS - 1;
        const window = {
            serverTime: clock.serverTime,
            candleOpenTime,
            candleCloseTime
        };
        console.log("===== OKX CLOCK SYNC =====");
        console.log("OKX UTC:", new Date(clock.serverTime).toISOString());
        console.log("Device UTC:", new Date(clock.deviceTime).toISOString());
        console.log("Server-device offset:", clock.offset, "ms");
        console.log("\n===== LOCKED CANDLE WINDOW =====");
        console.log("Candle open UTC:", new Date(candleOpenTime).toISOString());
        console.log("Candle close UTC:", new Date(candleCloseTime).toISOString());
        console.log("Window: LAST COMPLETED 5m CANDLE");
        console.log("All pairs use the SAME candle\n");
        const [info, ticker] = await Promise.all([
            (0, okx_client_1.getInstruments)(),
            (0, okx_client_1.getTickers24h)()
        ]);
        if (!Array.isArray(info) ||
            !Array.isArray(ticker)) {
            throw new Error("Invalid OKX API response");
        }
        const eligible = new Set(info
            .filter((s) => (0, market_filter_1.isEligibleFuturesUsdt)(s))
            .map((s) => s.symbol));
        const candidates = ticker
            .filter((t) => eligible.has(t.symbol))
            .map((t) => ({
            symbol: t.symbol,
            quoteVolume: Number(t.quoteVolume),
            trades24h: Number(t.count)
        }))
            .filter((t) => Number.isFinite(t.quoteVolume) &&
            Number.isFinite(t.trades24h));
        console.log("Eligible pairs:", candidates.length);
        console.log("Liquidity floor: NONE");
        console.log("Pair limit: NONE");
        console.log("\nScanning all pairs...\n");
        const results = [];
        let failed = 0;
        for (let i = 0; i < candidates.length; i += CONCURRENCY) {
            const batch = candidates.slice(i, i + CONCURRENCY);
            const batchResults = await Promise.all(batch.map(candidate => getAnomaly(candidate, window)));
            for (const result of batchResults) {
                if (result) {
                    results.push(result);
                }
                else {
                    failed++;
                }
            }
            (0, theme_1.progress)(Math.min(i + CONCURRENCY, candidates.length), candidates.length, "pairs scanned");
        }
        (0, theme_1.progressDone)();
        results.sort((a, b) => b.ratio - a.ratio);
        // The full-universe scan takes ~16 min through this server's egress
        // proxy (~2.4 s per OKX request), so the snapshot timestamp must be the
        // COMPLETION time, not the scan start (clock). Downstream freshness
        // checks measure age from it; stamping the start time made every
        // snapshot stale on arrival. scanStartedAt still records the true start.
        // Device time runs ~2 s behind OKX server time (clock.offset);
        // negligible at these scales.
        const completedAt = Date.now();
        const snapshot = {
            version: "V5",
            scanStartedAt: new Date(clock.serverTime).toISOString(),
            savedAt: new Date(completedAt).toISOString(),
            serverTime: completedAt,
            deviceTime: completedAt,
            clockOffsetMs: clock.offset,
            candleOpenTime,
            candleCloseTime,
            candleOpenISO: new Date(candleOpenTime).toISOString(),
            candleCloseISO: new Date(candleCloseTime).toISOString(),
            market: "OKX_USDT_SWAP",
            timeframe: "5m",
            baselineCandles: BASELINE_CANDLES,
            universe: candidates.length,
            analyzed: results.length,
            failed,
            results
        };
        await saveSnapshot(snapshot);
        console.log("\n===== TOP 30 VOLUME ANOMALIES =====\n");
        console.log((0, theme_1.table)({
            columns: [
                { header: "#", align: "right" },
                { header: "SYMBOL" },
                { header: "VOLUME", align: "right" },
                { header: "5M", align: "right" },
                { header: "BASELINE", align: "right" },
                { header: "PRICE", align: "right" },
                { header: "24H", align: "right" },
                { header: "LIQUIDITY" },
            ],
            rows: results.slice(0, 30).map((item, index) => {
                const liquidity = item.quoteVolume24h < 100000 ? "LOW" :
                    item.quoteVolume24h < 1000000 ? "MEDIUM" :
                        "HIGH";
                return [
                    String(index + 1).padStart(2, "0"),
                    item.symbol,
                    (0, theme_1.ratioColored)("x" + item.ratio.toFixed(2), item.ratio),
                    "$" + item.currentVolume.toFixed(0),
                    "$" + item.averageVolume.toFixed(0),
                    (0, theme_1.changeColored)(item.priceChange.toFixed(2) + "%", item.priceChange),
                    "$" + item.quoteVolume24h.toFixed(0),
                    liquidity,
                ];
            }),
        }));
        console.log("\n===== SNAPSHOT SAVED =====");
        console.log("File:", SNAPSHOT_FILE);
        console.log("Server timestamp:", snapshot.savedAt);
        console.log("Candle open:", snapshot.candleOpenISO);
        console.log("Candle close:", snapshot.candleCloseISO);
        console.log("\n===== SCAN SUMMARY =====");
        console.log("Universe:", candidates.length);
        console.log("Analyzed:", results.length);
        console.log("Failed:", failed);
        console.log("Status: DATA ONLY — NOT A TRADE SIGNAL");
    }
    catch (error) {
        console.log("\nRADAR FAILED:", error.message);
    }
}
main();
//# sourceMappingURL=volume-intelligence.js.map