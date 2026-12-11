import { getInstruments, getTickers24h } from "../okx-client";
import { isEligibleFuturesUsdt } from "./market-filter";
import {
  accent,
  bold,
  changeColored,
  dim,
  green,
  moduleHeader,
  red,
  table,
  yellow,
} from "../ui/theme";

function compact(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(2) + "K";
  return n.toFixed(0);
}

async function main() {
  console.log("");
  console.log(moduleHeader("GOATX / MARKET DISCOVERY", "OKX USDT-M SWAP · USDT UNIVERSE"));

  try {
    const [info, ticker] = await Promise.all([
      getInstruments(),
      getTickers24h()
    ]);

    if (
      !Array.isArray(info) ||
      !Array.isArray(ticker)
    ) {
      throw new Error("Invalid OKX API response");
    }

    const eligibleSymbols = new Set(
      info
        .filter((s: any) => isEligibleFuturesUsdt(s))
        .map((s: any) => s.symbol)
    );

    const markets = ticker
      .filter((t: any) => eligibleSymbols.has(t.symbol))
      .map((t: any) => ({
        symbol: t.symbol,
        price: Number(t.lastPrice),
        change24h: Number(t.priceChangePercent),
        quoteVolume: Number(t.quoteVolume),
        trades: Number(t.count)
      }))
      .filter((t: any) =>
        Number.isFinite(t.price) &&
        Number.isFinite(t.change24h) &&
        Number.isFinite(t.quoteVolume) &&
        Number.isFinite(t.trades) &&
        t.price > 0 &&
        t.quoteVolume >= 0 &&
        t.trades >= 0
      )
      .sort(
        (a: any, b: any) =>
          b.quoteVolume - a.quoteVolume
      );

    const top = markets.slice(0, 20);
    const bullish = top.filter((x: any) => x.change24h > 0).length;
    const bearish = top.filter((x: any) => x.change24h < 0).length;

    console.log(
      "  " + bold(`UNIVERSE ${markets.length} PAIRS`) +
      "  " + accent("TOP 20")
    );
    console.log(
      "  " + green(`▲ ${bullish} BULL`) +
      "  " + red(`▼ ${bearish} BEAR`)
    );
    console.log(dim("  ──────────────────────────────"));

    const rows = top.map((x: any, i: number) => {
      const up = x.change24h >= 0;
      const sign = x.change24h > 0 ? "+" : "";
      const symbol = x.symbol.replace(/USDT$/, "");

      return [
        String(i + 1).padStart(2, "0"),
        bold(symbol),
        up ? green("UP") : red("DOWN"),
        changeColored(sign + x.change24h.toFixed(2) + "%", x.change24h),
        "$" + compact(x.quoteVolume),
        // OKX does not publish a 24h trade count.
        x.trades > 0 ? compact(x.trades) : "—",
      ];
    });

    console.log(
      table({
        columns: [
          { header: "#", align: "right" },
          { header: "SYMBOL" },
          { header: "DIR" },
          { header: "PRICE CHG", align: "right" },
          { header: "VOL 24H", align: "right" },
          { header: "TRADES", align: "right" },
        ],
        rows,
      })
    );

    console.log(dim("  ──────────────────────────────"));
    console.log("  " + yellow("OBSERVATION ONLY"));
    console.log("  " + dim("24H MOMENTUM · NOT AN ENTRY SIGNAL"));
    console.log("");

  } catch (error: any) {
    console.log(
      "\n  " + red("DISCOVERY FAILED"),
      error.response?.data?.msg ?? error.message
    );
  }
}

main();
