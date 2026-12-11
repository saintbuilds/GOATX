"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OKX_API = void 0;
exports.toOkxInstId = toOkxInstId;
exports.toGoatxSymbol = toGoatxSymbol;
exports.getServerTime = getServerTime;
exports.getInstruments = getInstruments;
exports.getTickers24h = getTickers24h;
exports.getAllPrices = getAllPrices;
exports.getPrice = getPrice;
exports.getKlines = getKlines;
exports.getDepth = getDepth;
exports.getAggTrades = getAggTrades;
const axios_1 = __importDefault(require("axios"));
const node_https_1 = require("node:https");
// GOATX shared OKX public market-data client.
// USDT-margined perpetual swaps (SWAP, linear, settle USDT).
// Replaces the former Binance client: Binance is geo-blocked (HTTP 451)
// from this server, while OKX public REST is reachable.
//
// All functions return data in the shapes the GOATX modules already
// consume (formerly Binance shapes), so module logic stays unchanged.
// Internal symbol format stays Binance-style, e.g. BTCUSDT.
// OKX instrument IDs are BTC-USDT-SWAP.
//
// Known OKX gaps vs Binance (handled gracefully, never faked):
// - No 24h trade count: Ticker24h.count is 0 (unknown). The coordinator
//   treats 0 as "unknown" instead of gating tiers on it.
// - No aggregate trades: aggTrades are rebuilt from individual trades.
//   Very liquid pairs may need many pages; getAggTrades caps pages and
//   reports complete=false when the window is not fully covered.
// - Some Binance symbols are not listed on OKX (e.g. IDOL). getPrice()
//   returns null for them; callers must handle absence.
axios_1.default.defaults.httpsAgent = new node_https_1.Agent({
    family: 4,
    keepAlive: true
});
exports.OKX_API = "https://www.okx.com";
// OKX public endpoints answer 20 requests / 2 seconds per IP.
const PAGE_SLEEP_MS = 100;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
function toOkxInstId(symbol) {
    return `${symbol.replace(/USDT$/, "")}-USDT-SWAP`;
}
function toGoatxSymbol(instId) {
    return `${instId.replace(/-USDT-SWAP$/, "")}USDT`;
}
function isUsdtSwap(instId) {
    return instId.endsWith("-USDT-SWAP");
}
async function okxGet(path, params = {}, timeout = 20000, retries = 2) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const response = await axios_1.default.get(`${exports.OKX_API}${path}`, {
                params,
                timeout
            });
            const body = response.data;
            if (!body || body.code !== "0") {
                throw new Error(`OKX ${path} error ${body?.code ?? "?"}: ${body?.msg ?? "unknown"}`);
            }
            if (!Array.isArray(body.data)) {
                throw new Error(`OKX ${path}: unexpected response shape`);
            }
            return body.data;
        }
        catch (error) {
            lastError = error;
            // Do not retry a definitive "does not exist" (51001) etc.
            if (error.message?.includes("error 51001"))
                break;
            // Rate limit (HTTP 429 / OKX 50011): back off hard, never hammer.
            const rateLimited = error.response?.status === 429 ||
                error.message?.includes("error 50011") ||
                error.message?.includes("429");
            if (rateLimited) {
                if (attempt < 4)
                    await sleep(5000 * 3 ** attempt); // 5s, 15s, 45s, 135s
                else
                    break;
                continue;
            }
            if (attempt < retries)
                await sleep(200 * (attempt + 1));
        }
    }
    throw lastError;
}
async function getServerTime() {
    const data = await okxGet("/api/v5/public/time", {}, 15000);
    const ts = Number(data[0]?.ts);
    if (!Number.isFinite(ts) || ts <= 0) {
        throw new Error("Invalid OKX server time");
    }
    return ts;
}
let instrumentsCache = null;
async function getInstrumentsRaw() {
    if (!instrumentsCache) {
        instrumentsCache = await okxGet("/api/v5/public/instruments", { instType: "SWAP" }, 30000);
    }
    return instrumentsCache;
}
/** Contract value (base units per contract) per instrument, e.g. BTC 0.01. */
async function getContractValues() {
    const instruments = await getInstrumentsRaw();
    const map = new Map();
    for (const inst of instruments) {
        const ctVal = Number(inst.ctVal);
        if (typeof inst.instId === "string" &&
            Number.isFinite(ctVal) &&
            ctVal > 0) {
            map.set(inst.instId, ctVal);
        }
    }
    return map;
}
async function getInstruments() {
    const instruments = await getInstrumentsRaw();
    return instruments
        .filter((inst) => inst.state === "live" &&
        inst.ctType === "linear" &&
        inst.settleCcy === "USDT" &&
        typeof inst.instId === "string" &&
        isUsdtSwap(inst.instId))
        .map((inst) => ({
        symbol: toGoatxSymbol(inst.instId),
        status: "TRADING",
        quoteAsset: "USDT",
        baseAsset: inst.instId.split("-")[0],
        contractType: "PERPETUAL",
        marginAsset: "USDT"
    }));
}
function parseTickerRow(row) {
    if (typeof row.instId !== "string" || !isUsdtSwap(row.instId)) {
        return null;
    }
    const last = Number(row.last);
    const open24h = Number(row.open24h);
    const volCcy24h = Number(row.volCcy24h);
    if (!Number.isFinite(last) || last <= 0)
        return null;
    const priceChangePercent = Number.isFinite(open24h) && open24h > 0
        ? ((last - open24h) / open24h) * 100
        : 0;
    // OKX volCcy24h is 24h volume in BASE units; convert to USDT.
    const quoteVolume = Number.isFinite(volCcy24h) && volCcy24h >= 0
        ? volCcy24h * last
        : 0;
    return {
        symbol: toGoatxSymbol(row.instId),
        lastPrice: last,
        priceChangePercent,
        quoteVolume,
        count: 0 // OKX does not publish a 24h trade count.
    };
}
async function getTickers24h() {
    const data = await okxGet("/api/v5/market/tickers", { instType: "SWAP" }, 30000);
    const out = [];
    for (const row of data) {
        const parsed = parseTickerRow(row);
        if (parsed)
            out.push(parsed);
    }
    return out;
}
async function getAllPrices() {
    const tickers = await getTickers24h();
    const out = new Map();
    for (const t of tickers) {
        if (Number.isFinite(t.lastPrice) && t.lastPrice > 0) {
            out.set(t.symbol, t.lastPrice);
        }
    }
    return out;
}
/** Last price for one symbol, or null when the symbol is not on OKX. */
async function getPrice(symbol) {
    try {
        const data = await okxGet("/api/v5/market/ticker", { instId: toOkxInstId(symbol) }, 10000, 0);
        const last = Number(data[0]?.last);
        return Number.isFinite(last) && last > 0 ? last : null;
    }
    catch {
        return null;
    }
}
function barToMs(bar) {
    const match = /^(\d+)([mHDw])$/.exec(bar);
    if (!match)
        throw new Error(`Unsupported bar: ${bar}`);
    const n = Number(match[1]);
    const unit = match[2];
    const mult = unit === "m" ? 60_000 :
        unit === "H" ? 3_600_000 :
            unit === "D" ? 86_400_000 :
                604_800_000;
    return n * mult;
}
/**
 * Candles in Binance kline shape, ascending by open time:
 * [openTime, open, high, low, close, baseVolume, closeTime, quoteVolume].
 * OKX returns newest-first; `after` pages to older records (ts < after).
 * Without endTime the latest candles are returned, current candle included
 * (same as Binance klines without startTime).
 */
async function getKlines(symbol, interval, opts = {}) {
    const barMs = barToMs(interval);
    const limit = opts.limit ?? 100;
    const params = {
        instId: toOkxInstId(symbol),
        bar: interval,
        limit
    };
    if (opts.endTime !== undefined) {
        // after is exclusive: returns candles with ts < after.
        params.after = opts.endTime + 1;
    }
    const data = await okxGet("/api/v5/market/candles", params);
    // OKX row: [ts, o, h, l, c, vol(contracts), volCcy(base), volCcyQuote, confirm]
    const rows = data
        .map((r) => {
        const openTime = Number(r[0]);
        if (!Number.isFinite(openTime))
            return null;
        return [
            openTime,
            Number(r[1]),
            Number(r[2]),
            Number(r[3]),
            Number(r[4]),
            Number(r[6]), // base volume
            openTime + barMs - 1,
            Number(r[7]) // quote volume (USDT)
        ];
    })
        .filter((r) => r !== null)
        .filter(r => opts.startTime === undefined || r[0] >= opts.startTime)
        .sort((a, b) => a[0] - b[0]);
    return rows;
}
/**
 * Order book as Binance depth shape: { bids: [[price, baseQty]], asks: [...] }.
 * OKX sizes are in contracts; converted to base units via ctVal.
 */
async function getDepth(symbol, limit) {
    const [data, ctVals] = await Promise.all([
        okxGet("/api/v5/market/books", { instId: toOkxInstId(symbol), sz: limit }, 30000, 2),
        getContractValues()
    ]);
    const book = data[0];
    if (!book || !Array.isArray(book.bids) || !Array.isArray(book.asks)) {
        throw new Error(`OKX books: empty order book for ${symbol}`);
    }
    const ctVal = ctVals.get(toOkxInstId(symbol)) ?? 1;
    const parse = (levels) => levels
        .map(([p, q]) => {
        const price = Number(p);
        const qty = Number(q) * ctVal;
        return [price, qty];
    })
        .filter(([p, q]) => p > 0 && q > 0 && Number.isFinite(p) && Number.isFinite(q));
    return {
        bids: parse(book.bids),
        asks: parse(book.asks)
    };
}
/**
 * Aggregate trades for a closed 5m window, in Binance aggTrades shape.
 * Uses /market/history-trades (NOT /market/trades): the live endpoint
 * ignores the after/before cursors and always returns the newest trades,
 * while history-trades pages correctly toward older records.
 * OKX returns individual trades (limit 300/page max); they are mapped to
 * aggTrades: a = tradeId, p = price, q = base qty (contracts x ctVal),
 * T = timestamp, m = taker sold (buyer was maker).
 * `complete` is true only when the whole window was covered; otherwise
 * the caller treats the symbol as incomplete (never faked complete).
 */
async function getAggTrades(symbol, startTime, endTime, maxPages = 40) {
    const ctVals = await getContractValues();
    const ctVal = ctVals.get(toOkxInstId(symbol));
    if (ctVal === undefined) {
        throw new Error(`OKX: unknown instrument ${symbol}`);
    }
    const instId = toOkxInstId(symbol);
    const all = [];
    // OKX lists newest-first; `after` pages toward OLDER records, so the
    // cursor is the oldest tradeId seen so far. (`before` pages the other
    // way and would re-fetch the newest trades forever.)
    let after;
    let complete = false;
    let pages = 0;
    for (let page = 0; page < maxPages; page++) {
        const params = {
            instId,
            limit: 300
        };
        if (after !== undefined)
            params.after = after;
        const batch = await okxGet("/api/v5/market/history-trades", params, 15000);
        pages++;
        if (batch.length === 0) {
            complete = true;
            break;
        }
        for (const t of batch) {
            const ts = Number(t.ts);
            const id = Number(t.tradeId);
            if (!Number.isFinite(ts) || !Number.isFinite(id))
                continue;
            all.push({
                a: id,
                p: String(t.px),
                q: String(Number(t.sz) * ctVal),
                T: ts,
                // OKX side is the taker side: sell = aggressive sell = buyer maker.
                m: t.side === "sell"
            });
        }
        const oldest = batch[batch.length - 1];
        const oldestTs = Number(oldest?.ts);
        if (Number.isFinite(oldestTs) && oldestTs <= startTime ||
            batch.length < 300) {
            complete = true;
            break;
        }
        after = String(oldest?.tradeId);
        if (after === "undefined")
            break;
        await sleep(PAGE_SLEEP_MS);
    }
    // Dedupe by trade id, keep only the requested window, ascending by time.
    const unique = new Map();
    for (const trade of all) {
        if (trade.T >= startTime && trade.T <= endTime) {
            unique.set(trade.a, trade);
        }
    }
    const trades = Array.from(unique.values()).sort((a, b) => a.T - b.T || a.a - b.a);
    return { trades, complete, pages };
}
//# sourceMappingURL=okx-client.js.map