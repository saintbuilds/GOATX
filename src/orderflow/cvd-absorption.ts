
import { getAggTrades, getServerTime } from "../okx-client";
import fs from "fs";
import path from "path";
import {
  moduleHeader,
  table,
  green,
  red,
  yellow,
  changeColored,
  progress,
  progressDone
} from "../ui/theme";

function classificationColored(classification: string): string {
  if (
    classification === "BUY_ABSORPTION_CANDIDATE" ||
    classification === "BUY_FLOW_WITH_PRICE"
  ) {
    return green(classification);
  }
  if (
    classification === "SELL_ABSORPTION_CANDIDATE" ||
    classification === "SELL_FLOW_WITH_PRICE"
  ) {
    return red(classification);
  }
  if (classification === "INSUFFICIENT_DATA") {
    return yellow(classification);
  }
  return classification;
}

const SNAPSHOT_FILE = "data/snapshots/candidate-coordination.jsonl";
const OUTPUT_FILE = "data/snapshots/cvd-absorption.jsonl";

const MAX_CANDIDATES = 20;
const MIN_TRADES = 20;

interface AggTrade {
  a: number;
  p: string;
  q: string;
  T: number;
  m: boolean;
}

interface CoordinationSnapshot {
  version: string;
  generatedAt: number;
  serverTime: number;
  radarSnapshotTime: number;
  radarSnapshotAgeMs: number;
  candleOpenTime: number;
  candleCloseTime: number;
  candidateCount: number;
  candidates: Array<{
    symbol: string;
    ratio: number;
    currentVolume: number;
    averageVolume: number;
    priceChange: number;
    quoteVolume24h: number;
    trades24h: number;
    score: number;
    tier: string;
  }>;
}

interface CVDResult {
  symbol: string;
  trades: number;
  buyTrades: number;
  sellTrades: number;
  buyQuote: number;
  sellQuote: number;
  totalQuote: number;
  cvd: number;
  deltaPercent: number;
  firstPrice: number;
  lastPrice: number;
  priceChangePercent: number;
  classification: string;
  complete: boolean;
}

async function getServerTimeOkx(): Promise<number> {
  return getServerTime();
}

function loadCoordination(): CoordinationSnapshot {
  if (!fs.existsSync(SNAPSHOT_FILE)) {
    throw new Error("Candidate Coordinator snapshot tidak ditemukan");
  }

  const lines = fs.readFileSync(SNAPSHOT_FILE, "utf8")
    .trim()
    .split("\n");

  if (!lines.length || !lines[0]) {
    throw new Error("Candidate Coordinator snapshot kosong");
  }

  const snapshot = JSON.parse(
    lines[lines.length - 1]
  ) as CoordinationSnapshot;

  if (
    snapshot.version !== "CANDIDATE_COORDINATION_V1" ||
    !Number.isFinite(snapshot.generatedAt) ||
    !Number.isFinite(snapshot.serverTime) ||
    !Number.isFinite(snapshot.radarSnapshotTime) ||
    !Number.isFinite(snapshot.radarSnapshotAgeMs) ||
    !Number.isFinite(snapshot.candleOpenTime) ||
    !Number.isFinite(snapshot.candleCloseTime) ||
    !Number.isInteger(snapshot.candidateCount) ||
    !Array.isArray(snapshot.candidates)
  ) {
    throw new Error("Format Candidate Coordinator tidak valid");
  }

  if (
    snapshot.candleOpenTime % 300000 !== 0 ||
    snapshot.candleCloseTime !== snapshot.candleOpenTime + 300000 - 1
  ) {
    throw new Error("Timestamp candle Coordinator tidak valid");
  }

  if (
    snapshot.candidateCount < 1 ||
    snapshot.candidateCount > MAX_CANDIDATES ||
    snapshot.candidates.length !== snapshot.candidateCount
  ) {
    throw new Error("Jumlah kandidat Coordinator tidak valid");
  }

  const symbols = new Set<string>();

  for (const candidate of snapshot.candidates) {
    if (
      typeof candidate.symbol !== "string" ||
      !candidate.symbol.endsWith("USDT") ||
      symbols.has(candidate.symbol) ||
      ![
        candidate.ratio,
        candidate.currentVolume,
        candidate.averageVolume,
        candidate.priceChange,
        candidate.quoteVolume24h,
        candidate.trades24h,
        candidate.score
      ].every(Number.isFinite) ||
      typeof candidate.tier !== "string"
    ) {
      throw new Error("Data kandidat Coordinator tidak valid");
    }

    symbols.add(candidate.symbol);
  }

  return snapshot;
}

async function fetchAggTrades(
  symbol: string,
  startTime: number,
  endTime: number
): Promise<{
  trades: AggTrade[];
  complete: boolean;
}> {
  const data = await getAggTrades(symbol, startTime, endTime);

  return {
    trades: data.trades,
    complete: data.complete
  };
}

function analyzeTrades(
  symbol: string,
  trades: AggTrade[],
  complete: boolean
): CVDResult {
  let buyQuote = 0;
  let sellQuote = 0;
  let buyTrades = 0;
  let sellTrades = 0;

  for (const trade of trades) {
    const quote =
      Number(trade.p) * Number(trade.q);

    if (!Number.isFinite(quote) || quote <= 0) {
      continue;
    }

    // Buyer is maker = seller was aggressive taker.
    if (trade.m) {
      sellQuote += quote;
      sellTrades++;
    } else {
      buyQuote += quote;
      buyTrades++;
    }
  }

  const totalQuote = buyQuote + sellQuote;
  const cvd = buyQuote - sellQuote;

  const deltaPercent =
    totalQuote > 0
      ? (cvd / totalQuote) * 100
      : 0;

  const firstPrice =
    trades.length > 0
      ? Number(trades[0].p)
      : 0;

  const lastPrice =
    trades.length > 0
      ? Number(trades[trades.length - 1].p)
      : 0;

  const priceChangePercent =
    firstPrice > 0
      ? ((lastPrice - firstPrice) / firstPrice) * 100
      : 0;

  let classification = "MIXED_FLOW";

  if (!complete || trades.length < MIN_TRADES || totalQuote <= 0) {
    classification = "INSUFFICIENT_DATA";
  } else if (
    deltaPercent >= 20 &&
    priceChangePercent < 0.10
  ) {
    classification = "BUY_ABSORPTION_CANDIDATE";
  } else if (
    deltaPercent <= -20 &&
    priceChangePercent > -0.10
  ) {
    classification = "SELL_ABSORPTION_CANDIDATE";
  } else if (
    deltaPercent >= 20 &&
    priceChangePercent >= 0.10
  ) {
    classification = "BUY_FLOW_WITH_PRICE";
  } else if (
    deltaPercent <= -20 &&
    priceChangePercent <= -0.10
  ) {
    classification = "SELL_FLOW_WITH_PRICE";
  }

  return {
    symbol,
    trades: trades.length,
    buyTrades,
    sellTrades,
    buyQuote,
    sellQuote,
    totalQuote,
    cvd,
    deltaPercent,
    firstPrice,
    lastPrice,
    priceChangePercent,
    classification,
    complete
  };
}

async function main() {
  console.log("\n" + moduleHeader(
    "GOATX CVD & ABSORPTION V1",
    "Candidate Coordinator V1 · OKX Aggregate Trades · 5m candle"
  ));

  const coordination = loadCoordination();
  const serverTime = await getServerTimeOkx();

  // Freshness window widened 15 -> 30 min (OKX/proxy: radar takes ~16 min, candle is ~20-30 min old by signal time).
  const coordinatorAge = serverTime - coordination.generatedAt;
  const radarAge = serverTime - coordination.radarSnapshotTime;

  if (
    coordinatorAge < 0 ||
    coordinatorAge > 30 * 60 * 1000
  ) {
    throw new Error(
      `Coordinator snapshot stale: ${Math.round(coordinatorAge / 1000)} sec`
    );
  }

  if (
    radarAge < 0 ||
    radarAge > 30 * 60 * 1000
  ) {
    throw new Error(
      `Underlying Radar snapshot stale: ${Math.round(radarAge / 1000)} sec`
    );
  }

  if (coordination.candleCloseTime >= serverTime) {
    throw new Error("Coordinator candle belum selesai");
  }

  const candidates = coordination.candidates.map(item => item.symbol);

  console.log("Candidate source: Candidate Coordinator V1");
  console.log("Coordinator age:", Math.round(coordinatorAge / 1000), "sec");
  console.log("Radar snapshot age:", Math.round(radarAge / 1000), "sec");
  console.log("Candidates:", candidates.length);
  console.log(
    "Candle:",
    new Date(coordination.candleOpenTime).toISOString()
  );
  console.log(
    "Window:",
    new Date(coordination.candleCloseTime).toISOString()
  );

  const results: CVDResult[] = [];
  const failures: string[] = [];
  const rows: string[][] = [];

  // Same reason as trade-flow: OKX fetches are slow from this server, so
  // candidates run in parallel batches of 4 (results keep candidate order).
  const CONCURRENCY = 4;

  for (let start = 0; start < candidates.length; start += CONCURRENCY) {
    const batch = candidates.slice(start, start + CONCURRENCY);
    const outcomes = await Promise.allSettled(
      batch.map(async (symbol) => {
        const data = await fetchAggTrades(
          symbol,
          coordination.candleOpenTime,
          coordination.candleCloseTime
        );
        return { symbol, result: analyzeTrades(symbol, data.trades, data.complete) };
      })
    );

    for (let i = 0; i < batch.length; i++) {
      const symbol = batch[i];
      const outcome = outcomes[i];

      if (outcome.status === "fulfilled") {
        const result = outcome.value.result;

        results.push(result);

        rows.push([
          symbol,
          String(result.trades),
          green("$" + Math.round(result.buyQuote)),
          red("$" + Math.round(result.sellQuote)),
          changeColored("$" + Math.round(result.cvd), result.cvd),
          changeColored(result.deltaPercent.toFixed(2) + "%", result.deltaPercent),
          changeColored(result.priceChangePercent.toFixed(3) + "%", result.priceChangePercent),
          classificationColored(result.classification),
          result.complete ? green("true") : red("false")
        ]);

        progress(
          results.length + failures.length,
          candidates.length,
          `${symbol} · ${result.trades.toLocaleString("en-US")} trades`
        );
      } else {
        failures.push(symbol);

        progressDone();
        console.log(red(
          `${symbol} | FAILED: ${
            outcome.reason?.response?.status || outcome.reason?.message
          }`
        ));
        progress(
          results.length + failures.length,
          candidates.length,
          `${symbol} · FAILED`
        );
      }
    }
  }

  progressDone();

  if (rows.length) {
    console.log("\n" + table({
      columns: [
        { header: "SYMBOL" },
        { header: "TRADES", align: "right" },
        { header: "BUY", align: "right" },
        { header: "SELL", align: "right" },
        { header: "CVD", align: "right" },
        { header: "DELTA", align: "right" },
        { header: "PRICE CHG", align: "right" },
        { header: "CLASSIFICATION" },
        { header: "COMPLETE" }
      ],
      rows
    }));
  }

  fs.mkdirSync(
    path.dirname(OUTPUT_FILE),
    { recursive: true }
  );

  const output = {
    version: "CVD_ABSORPTION_V1",
    generatedAt: serverTime,
    coordinatorSnapshotTime: coordination.serverTime,
    radarSnapshotTime: coordination.radarSnapshotTime,
    candidateCoordinatorAgeMs: coordinatorAge,
    radarSnapshotAgeMs: radarAge,
    candleOpenTime: coordination.candleOpenTime,
    candleCloseTime: coordination.candleCloseTime,
    candidates: candidates.length,
    analyzed: results.length,
    failed: failures.length,
    failures,
    results
  };

  fs.appendFileSync(
    OUTPUT_FILE,
    JSON.stringify(output) + "\n"
  );

  console.log("\n===== CVD SUMMARY =====");
  console.log("Candidates:", candidates.length);
  console.log("Analyzed:", results.length);
  console.log("Failed:", failures.length);
  console.log(
    "Complete:",
    results.filter(r => r.complete).length,
    "/",
    results.length
  );
  console.log("Saved:", OUTPUT_FILE);
  console.log("Status: OBSERVATION ONLY — NOT A TRADE SIGNAL");
}

main().catch(error => {
  console.error("\nFATAL:", error.message);
  process.exitCode = 1;
});
