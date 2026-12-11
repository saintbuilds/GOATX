// SYNTHETIC self-test: fabricated candles, NOT market data. Verifies the
// TP/SL evaluator and risk-level direction logic, especially SHORT/SELL.
import { evaluateTpSl } from "./tpsl-collector";
import { computeRiskLevels } from "../signals/risk-levels";

let pass = 0, fail = 0;
function check(name: string, cond: boolean) {
  console.log(`${cond ? "PASS" : "FAIL"} [SYNTHETIC] ${name}`);
  cond ? pass++ : fail++;
}
const c = (m: number, high: number, low: number) => ({ openTime: m * 60000, high, low });

// LONG entry 100, TP 101, SL 99
check("LONG TP first = WIN", evaluateTpSl("LONG", 101, 99, [c(1, 100.5, 99.5), c(2, 101.2, 100.4)]).status === "WIN");
check("LONG SL first = LOSS", evaluateTpSl("LONG", 101, 99, [c(1, 100.4, 98.9), c(2, 101.5, 100)]).status === "LOSS");
check("LONG neither = OPEN", evaluateTpSl("LONG", 101, 99, [c(1, 100.5, 99.5)]).status === "OPEN");
const amb = evaluateTpSl("LONG", 101, 99, [c(1, 101.5, 98.5)]);
check("LONG both same candle = LOSS+ambiguous", amb.status === "LOSS" && amb.ambiguous);
// SHORT entry 100, TP 99, SL 101 (mirrored)
check("SHORT TP first = WIN", evaluateTpSl("SHORT", 99, 101, [c(1, 100.5, 99.5), c(2, 99.6, 98.8)]).status === "WIN");
check("SHORT SL first = LOSS", evaluateTpSl("SHORT", 99, 101, [c(1, 101.2, 99.6), c(2, 100, 98.5)]).status === "LOSS");
check("SHORT neither = OPEN", evaluateTpSl("SHORT", 99, 101, [c(1, 100.5, 99.5)]).status === "OPEN");
const ambS = evaluateTpSl("SHORT", 99, 101, [c(1, 101.5, 98.5)]);
check("SHORT both same candle = LOSS+ambiguous", ambS.status === "LOSS" && ambS.ambiguous);

// Risk levels direction sanity with flat synthetic candles
const flat = Array.from({ length: 20 }, () => ({ high: 100.4, low: 99.6, close: 100 }));
const long = computeRiskLevels("LONG", 100, flat);
const short = computeRiskLevels("SHORT", 100, flat);
check("LONG levels SL<entry<TP1<TP2", long.stopLoss! < 100 && long.tp1! > 100 && long.tp2! > long.tp1!);
check("SHORT levels TP2<TP1<entry<SL", short.tp2! < short.tp1! && short.tp1! < 100 && short.stopLoss! > 100);
check("RR 1R both sides", Math.abs((long.tp1! - 100) - (100 - long.stopLoss!)) < 0.01 &&
  Math.abs((100 - short.tp1!) - (short.stopLoss! - 100)) < 0.01);

console.log(`[SYNTHETIC] ${pass} pass, ${fail} fail`);
if (fail) process.exitCode = 1;
