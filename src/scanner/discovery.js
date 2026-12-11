"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const okx_client_1 = require("../okx-client");
const market_filter_1 = require("./market-filter");
const theme_1 = require("../ui/theme");
function compact(n) {
    if (n >= 1e9)
        return (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6)
        return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3)
        return (n / 1e3).toFixed(2) + "K";
    return n.toFixed(0);
}
async function main() {
    console.log("");
    console.log((0, theme_1.moduleHeader)("GOATX / MARKET DISCOVERY", "OKX USDT-M SWAP · USDT UNIVERSE"));
    try {
        const [info, ticker] = await Promise.all([
            (0, okx_client_1.getInstruments)(),
            (0, okx_client_1.getTickers24h)()
        ]);
        if (!Array.isArray(info) ||
            !Array.isArray(ticker)) {
            throw new Error("Invalid OKX API response");
        }
        const eligibleSymbols = new Set(info
            .filter((s) => (0, market_filter_1.isEligibleFuturesUsdt)(s))
            .map((s) => s.symbol));
        const markets = ticker
            .filter((t) => eligibleSymbols.has(t.symbol))
            .map((t) => ({
            symbol: t.symbol,
            price: Number(t.lastPrice),
            change24h: Number(t.priceChangePercent),
            quoteVolume: Number(t.quoteVolume),
            trades: Number(t.count)
        }))
            .filter((t) => Number.isFinite(t.price) &&
            Number.isFinite(t.change24h) &&
            Number.isFinite(t.quoteVolume) &&
            Number.isFinite(t.trades) &&
            t.price > 0 &&
            t.quoteVolume >= 0 &&
            t.trades >= 0)
            .sort((a, b) => b.quoteVolume - a.quoteVolume);
        const top = markets.slice(0, 20);
        const bullish = top.filter((x) => x.change24h > 0).length;
        const bearish = top.filter((x) => x.change24h < 0).length;
        console.log("  " + (0, theme_1.bold)(`UNIVERSE ${markets.length} PAIRS`) +
            "  " + (0, theme_1.accent)("TOP 20"));
        console.log("  " + (0, theme_1.green)(`▲ ${bullish} BULL`) +
            "  " + (0, theme_1.red)(`▼ ${bearish} BEAR`));
        console.log((0, theme_1.dim)("  ──────────────────────────────"));
        const rows = top.map((x, i) => {
            const up = x.change24h >= 0;
            const sign = x.change24h > 0 ? "+" : "";
            const symbol = x.symbol.replace(/USDT$/, "");
            return [
                String(i + 1).padStart(2, "0"),
                (0, theme_1.bold)(symbol),
                up ? (0, theme_1.green)("UP") : (0, theme_1.red)("DOWN"),
                (0, theme_1.changeColored)(sign + x.change24h.toFixed(2) + "%", x.change24h),
                "$" + compact(x.quoteVolume),
                // OKX does not publish a 24h trade count.
                x.trades > 0 ? compact(x.trades) : "—",
            ];
        });
        console.log((0, theme_1.table)({
            columns: [
                { header: "#", align: "right" },
                { header: "SYMBOL" },
                { header: "DIR" },
                { header: "PRICE CHG", align: "right" },
                { header: "VOL 24H", align: "right" },
                { header: "TRADES", align: "right" },
            ],
            rows,
        }));
        console.log((0, theme_1.dim)("  ──────────────────────────────"));
        console.log("  " + (0, theme_1.yellow)("OBSERVATION ONLY"));
        console.log("  " + (0, theme_1.dim)("24H MOMENTUM · NOT AN ENTRY SIGNAL"));
        console.log("");
    }
    catch (error) {
        console.log("\n  " + (0, theme_1.red)("DISCOVERY FAILED"), error.response?.data?.msg ?? error.message);
    }
}
main();
//# sourceMappingURL=discovery.js.map