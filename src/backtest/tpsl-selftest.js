"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// SYNTHETIC self-test: fabricated candles, NOT market data. Verifies the
// TP/SL evaluator and risk-level direction logic, especially SHORT/SELL.
const tpsl_collector_1 = require("./tpsl-collector");
const risk_levels_1 = require("../signals/risk-levels");
let pass = 0, fail = 0;
function check(name, cond) {
    console.log(`${cond ? "PASS" : "FAIL"} [SYNTHETIC] ${name}`);
    cond ? pass++ : fail++;
}
const c = (m, high, low) => ({ openTime: m * 60000, high, low });
// LONG entry 100, TP 101, SL 99
check("LONG TP first = WIN", (0, tpsl_collector_1.evaluateTpSl)("LONG", 101, 99, [c(1, 100.5, 99.5), c(2, 101.2, 100.4)]).status === "WIN");
check("LONG SL first = LOSS", (0, tpsl_collector_1.evaluateTpSl)("LONG", 101, 99, [c(1, 100.4, 98.9), c(2, 101.5, 100)]).status === "LOSS");
check("LONG neither = OPEN", (0, tpsl_collector_1.evaluateTpSl)("LONG", 101, 99, [c(1, 100.5, 99.5)]).status === "OPEN");
const amb = (0, tpsl_collector_1.evaluateTpSl)("LONG", 101, 99, [c(1, 101.5, 98.5)]);
check("LONG both same candle = LOSS+ambiguous", amb.status === "LOSS" && amb.ambiguous);
// SHORT entry 100, TP 99, SL 101 (mirrored)
check("SHORT TP first = WIN", (0, tpsl_collector_1.evaluateTpSl)("SHORT", 99, 101, [c(1, 100.5, 99.5), c(2, 99.6, 98.8)]).status === "WIN");
check("SHORT SL first = LOSS", (0, tpsl_collector_1.evaluateTpSl)("SHORT", 99, 101, [c(1, 101.2, 99.6), c(2, 100, 98.5)]).status === "LOSS");
check("SHORT neither = OPEN", (0, tpsl_collector_1.evaluateTpSl)("SHORT", 99, 101, [c(1, 100.5, 99.5)]).status === "OPEN");
const ambS = (0, tpsl_collector_1.evaluateTpSl)("SHORT", 99, 101, [c(1, 101.5, 98.5)]);
check("SHORT both same candle = LOSS+ambiguous", ambS.status === "LOSS" && ambS.ambiguous);
// Risk levels direction sanity with flat synthetic candles
const flat = Array.from({ length: 20 }, () => ({ high: 100.4, low: 99.6, close: 100 }));
const long = (0, risk_levels_1.computeRiskLevels)("LONG", 100, flat);
const short = (0, risk_levels_1.computeRiskLevels)("SHORT", 100, flat);
check("LONG levels SL<entry<TP1<TP2", long.stopLoss < 100 && long.tp1 > 100 && long.tp2 > long.tp1);
check("SHORT levels TP2<TP1<entry<SL", short.tp2 < short.tp1 && short.tp1 < 100 && short.stopLoss > 100);
check("RR 1R both sides", Math.abs((long.tp1 - 100) - (100 - long.stopLoss)) < 0.01 &&
    Math.abs((100 - short.tp1) - (short.stopLoss - 100)) < 0.01);
console.log(`[SYNTHETIC] ${pass} pass, ${fail} fail`);
if (fail)
    process.exitCode = 1;
//# sourceMappingURL=tpsl-selftest.js.map