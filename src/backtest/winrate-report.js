"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const promises_1 = require("node:fs/promises");
const theme_1 = require("../ui/theme");
// Win-rate breakdown over TP/SL outcomes. Framework only: with a handful of
// closed signals any percentage is noise. Rule of thumb used here: <30
// closed = anecdote, 30-99 = directional hint, >=100 = first usable read
// (95% CI roughly +/-10pp), >=300 for tuning decisions (+/-6pp).
const OUTPUT = "data/snapshots/tpsl-outcomes.jsonl";
async function readRows(file) {
    try {
        return (await (0, promises_1.readFile)(file, "utf8")).split("\n").filter(Boolean).map(l => JSON.parse(l));
    }
    catch {
        return [];
    }
}
function bucket(score) {
    if (!Number.isFinite(score))
        return "score ?";
    if (score >= 80)
        return "score 80+";
    if (score >= 70)
        return "score 70-79";
    if (score >= 60)
        return "score 60-69";
    return "score <60";
}
async function main() {
    const rows = await readRows(OUTPUT);
    const signals = new Map(rows.filter(r => r.type === "SIGNAL").map(r => [r.id, r]));
    const last = new Map();
    for (const r of rows)
        if (r.type === "OUTCOME")
            last.set(r.id, r);
    const joined = [...last.values()].map(o => ({ ...signals.get(o.id), ...o }));
    const closed = joined.filter(r => r.status === "WIN" || r.status === "LOSS");
    console.log("\n" + (0, theme_1.moduleHeader)("GOATX WIN-RATE REPORT (TP/SL)", "Menang = TP kena duluan"));
    console.log((0, theme_1.dim)("Signals:") + ` ${joined.length} · closed ${closed.length} · open ${joined.length - closed.length}`);
    if (closed.length < 100) {
        console.log((0, theme_1.dim)(`Sample warning: ${closed.length} closed signals is far below the ~100 needed for a usable win rate. Percentages below are bookkeeping, not evidence.`));
    }
    const group = (label, key) => {
        const map = new Map();
        for (const r of joined) {
            const k = key(r);
            if (!map.has(k))
                map.set(k, []);
            map.get(k).push(r);
        }
        console.log((0, theme_1.dim)(`\nBy ${label}:`));
        for (const [k, rs] of [...map.entries()].sort()) {
            const w = rs.filter(r => r.status === "WIN").length;
            const l = rs.filter(r => r.status === "LOSS").length;
            const o = rs.length - w - l;
            const wr = w + l ? ` winrate ${(100 * w / (w + l)).toFixed(1)}%` : "";
            console.log(`  ${k.padEnd(28)} n=${rs.length} W=${w} L=${l} OPEN=${o}${wr}`);
        }
    };
    group("source", r => String(r.source || "?"));
    group("direction", r => String(r.direction || "?"));
    group("score bucket", r => bucket(r.score));
    group("tier", r => String(r.signalTier || "?"));
    group("data quality", r => String(r.dataQuality || "?"));
    group("TP/SL source", r => String(r.tpSlSource || "?"));
}
main().catch(error => {
    console.error("WINRATE REPORT ERROR:", error.message);
    process.exitCode = 1;
});
//# sourceMappingURL=winrate-report.js.map