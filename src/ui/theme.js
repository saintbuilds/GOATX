"use strict";
// GOATX shared terminal theme.
//
// Single source of truth for terminal presentation across all modules.
// Palette mirrors the theme in command-center.js (ocean blue truecolor
// accents + 256-color semantic palette) so the menu and the modules look
// like one app. ANSI only — no dependencies, no side effects.
//
// Usage:
//   import { C, bold, dim, table, moduleHeader } from "../ui/theme";
//
// Presentation only: nothing in here touches data, snapshots, network,
// or the license check.
Object.defineProperty(exports, "__esModule", { value: true });
exports.OCEAN = exports.D = exports.B = exports.R = exports.C = void 0;
exports.color = color;
exports.green = green;
exports.red = red;
exports.yellow = yellow;
exports.muted = muted;
exports.accent = accent;
exports.bold = bold;
exports.dim = dim;
exports.truncate = truncate;
exports.stripAnsi = stripAnsi;
exports.visibleLength = visibleLength;
exports.sliceVisible = sliceVisible;
exports.moduleHeader = moduleHeader;
exports.table = table;
exports.changeColored = changeColored;
exports.ratioColored = ratioColored;
exports.progress = progress;
exports.progressDone = progressDone;
// ─── Palette (mirrors command-center.js theme C) ─────────────────────
exports.C = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    italic: "\x1b[3m",
    underline: "\x1b[4m",
    inverse: "\x1b[7m",
    // Primary palette
    bg: "\x1b[48;5;233m",
    fg: "\x1b[38;5;255m",
    muted: "\x1b[38;5;244m",
    subtle: "\x1b[38;5;239m",
    accent: "\x1b[38;5;51m",
    cyan: "\x1b[38;5;51m",
    accentBg: "\x1b[48;5;23m",
    // Semantic colors
    green: "\x1b[38;5;42m",
    greenBg: "\x1b[48;5;22m",
    red: "\x1b[38;5;196m",
    redBg: "\x1b[48;5;52m",
    yellow: "\x1b[38;5;220m",
    yellowBg: "\x1b[48;5;100m",
    orange: "\x1b[38;5;208m",
    purple: "\x1b[38;5;141m",
    // Grays
    g1: "\x1b[38;5;236m",
    g2: "\x1b[38;5;240m",
    g3: "\x1b[38;5;244m",
    g4: "\x1b[38;5;248m",
    // Utility
    black: "\x1b[38;5;0m",
    white: "\x1b[38;5;231m",
};
exports.R = exports.C.reset;
exports.B = exports.C.bold;
exports.D = exports.C.dim;
// Truecolor ocean-blue accents (same values as command-center.js).
exports.OCEAN = {
    accent: "\x1b[1;38;2;87;205;255m",
    border: "\x1b[38;2;75;119;205m",
    title: "\x1b[1;38;2;130;190;255m",
    clock: "\x1b[38;2;125;145;174m",
    key: "\x1b[38;2;70;210;255m",
    keyWide: "\x1b[38;2;165;135;255m",
};
// ─── Text helpers ─────────────────────────────────────────────────────
function color(str, c) {
    return c + str + exports.R;
}
function green(s) {
    return color(s, exports.C.green);
}
function red(s) {
    return color(s, exports.C.red);
}
function yellow(s) {
    return color(s, exports.C.yellow);
}
function muted(s) {
    return color(s, exports.C.muted);
}
function accent(s) {
    return color(s, exports.C.accent);
}
function bold(s) {
    return exports.B + s + exports.R;
}
function dim(s) {
    return exports.D + s + exports.R;
}
function truncate(s, n) {
    if (visibleLength(s) <= n)
        return s;
    return sliceVisible(s, n - 1) + "…";
}
// ─── ANSI-aware measurement ───────────────────────────────────────────
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;
function stripAnsi(s) {
    return s.replace(ANSI_RE, "");
}
function visibleLength(s) {
    return stripAnsi(s).length;
}
/** Slice the first `n` visible characters, keeping ANSI codes intact. */
function sliceVisible(s, n) {
    let out = "";
    let visible = 0;
    let i = 0;
    while (i < s.length && visible < n) {
        if (s[i] === "\x1b") {
            const m = /^\x1b\[[0-9;?]*[A-Za-z]/.exec(s.slice(i));
            if (m) {
                out += m[0];
                i += m[0].length;
                continue;
            }
        }
        out += s[i];
        visible += 1;
        i += 1;
    }
    return out;
}
// ─── Module header ────────────────────────────────────────────────────
// Standard two-line header for module screens, matching the menu style:
// bold ocean title + gray subtitle. Pass subtitle "" to omit the 2nd line.
function moduleHeader(title, subtitle = "") {
    const lines = [`${exports.OCEAN.title}  ${title}${exports.R}`];
    if (subtitle)
        lines.push(`${exports.OCEAN.clock}  ${subtitle}${exports.R}`);
    return lines.join("\n");
}
function table(options) {
    const { columns, rows } = options;
    const gutter = options.gutter ?? 2;
    const indent = options.indent ?? "  ";
    const gap = " ".repeat(gutter);
    const widths = columns.map((col, ci) => {
        let w = visibleLength(col.header);
        for (const row of rows) {
            const cell = row[ci] ?? "";
            w = Math.max(w, visibleLength(cell));
        }
        if (col.maxWidth !== undefined)
            w = Math.min(w, col.maxWidth);
        return w;
    });
    const renderCell = (cell, ci) => {
        const col = columns[ci];
        const max = widths[ci];
        let text = cell;
        if (col.maxWidth !== undefined && visibleLength(text) > col.maxWidth) {
            text = truncate(text, col.maxWidth);
        }
        const len = visibleLength(text);
        if (col.align === "right")
            return " ".repeat(Math.max(0, max - len)) + text;
        return text + " ".repeat(Math.max(0, max - len));
    };
    const headerLine = indent +
        bold(columns
            .map((col, ci) => renderCell(col.header, ci))
            .join(gap));
    const sepLine = indent +
        dim(widths.map((w) => "─".repeat(w)).join(gap));
    const bodyLines = rows.map((row) => indent + row.map((cell, ci) => renderCell(cell, ci)).join(gap));
    return [headerLine, sepLine, ...bodyLines].join("\n");
}
// ─── Value colorizers (shared conventions) ────────────────────────────
// Price/change: green when >= 0, red when < 0. Pass the already formatted
// string plus the raw number so the sign and the color always agree.
function changeColored(formatted, value) {
    return value >= 0 ? green(formatted) : red(formatted);
}
/** Ratio / volume multiple: accent when notable (>= 2x), plain otherwise. */
function ratioColored(formatted, value) {
    return value >= 2 ? accent(formatted) : formatted;
}
// ─── Live progress ────────────────────────────────────────────────────
// One-line progress for per-symbol fetch loops: rewrites the same line
// while the loop runs, so a long fetch feels alive instead of frozen.
// On a TTY the line updates in place (\r + clear-to-EOL); when output is
// piped it falls back to one dim line per call so logs stay readable.
let progressActive = false;
function progress(current, total, label) {
    const line = `  ${current}/${total} ${label}`;
    if (process.stdout.isTTY) {
        process.stdout.write(`\r\x1b[K${dim(line)}`);
    }
    else {
        console.log(dim(line));
    }
    progressActive = true;
}
/** End a live progress line (moves to the next line on a TTY). No-op if none is open. */
function progressDone() {
    if (process.stdout.isTTY && progressActive) {
        process.stdout.write("\n");
    }
    progressActive = false;
}
//# sourceMappingURL=theme.js.map