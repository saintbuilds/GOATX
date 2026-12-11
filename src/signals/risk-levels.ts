// Shared TP/SL levels, same formula as signal-intelligence
// computeRiskManagement: ATR(14) from recent candles, SL beyond nearest
// support/resistance or 1.5xATR (whichever is further), TP1 = 1R,
// TP2 = 2R, TP3 = 3R where R = |entry - SL|.
export type Candle = { high: number; low: number; close: number };
export type RiskLevels = {
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  riskReward: number | null;
  warnings: string[];
};

function roundPrice(value: number): number {
  if (!Number.isFinite(value)) return value;
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? 2 : abs >= 100 ? 3 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
  return Number(value.toFixed(decimals));
}

export function computeRiskLevels(
  direction: "LONG" | "SHORT",
  entryPrice: number,
  klines: Candle[] | null
): RiskLevels {
  const warnings: string[] = [];
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return { stopLoss: null, tp1: null, tp2: null, tp3: null, riskReward: null, warnings: ["No valid entry data"] };
  }
  const valid = (klines || []).filter(k =>
    Number.isFinite(k.high) && Number.isFinite(k.low) && Number.isFinite(k.close) &&
    k.high >= k.low && k.low > 0
  );

  let atr = entryPrice * 0.01;
  if (valid.length >= 14) {
    const recent = valid.slice(-14);
    let total = 0;
    for (let i = 1; i < recent.length; i++) {
      const k = recent[i];
      const prevClose = recent[i - 1].close;
      total += Math.max(k.high - k.low, Math.abs(k.high - prevClose), Math.abs(k.low - prevClose));
    }
    const calculated = total / 13;
    if (Number.isFinite(calculated) && calculated > 0) atr = calculated;
    else warnings.push("ATR invalid; using 1% entry fallback");
  } else {
    warnings.push("Insufficient candles; using 1% entry fallback for ATR");
  }

  const sign = direction === "LONG" ? 1 : -1;
  const atrStop = entryPrice - sign * atr * 1.5;
  let stopLoss: number;
  if (direction === "LONG") {
    const support = valid.slice(-20).map(k => k.low).filter(p => p < entryPrice).sort((a, b) => b - a)[0];
    stopLoss = support !== undefined ? Math.min(atrStop, support - atr * 0.1) : atrStop;
    if (!(stopLoss > 0 && stopLoss < entryPrice)) stopLoss = atrStop;
  } else {
    const resistance = valid.slice(-20).map(k => k.high).filter(p => p > entryPrice).sort((a, b) => a - b)[0];
    stopLoss = resistance !== undefined ? Math.max(atrStop, resistance + atr * 0.1) : atrStop;
    if (!(stopLoss > entryPrice)) stopLoss = atrStop;
  }

  const risk = Math.abs(entryPrice - stopLoss);
  if (!(risk > 0 && Number.isFinite(risk))) {
    return { stopLoss: null, tp1: null, tp2: null, tp3: null, riskReward: null, warnings: [...warnings, "Invalid risk; targets withheld"] };
  }
  return {
    stopLoss: roundPrice(stopLoss),
    tp1: roundPrice(entryPrice + sign * risk),
    tp2: roundPrice(entryPrice + sign * risk * 2),
    tp3: roundPrice(entryPrice + sign * risk * 3),
    riskReward: 1,
    warnings
  };
}
