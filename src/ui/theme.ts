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

// ─── Palette (mirrors command-center.js theme C) ─────────────────────
export const C = {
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
} as const;

export const R = C.reset;
export const B = C.bold;
export const D = C.dim;

// Truecolor ocean-blue accents (same values as command-center.js).
export const OCEAN = {
  accent: "\x1b[1;38;2;87;205;255m",
  border: "\x1b[38;2;75;119;205m",
  title: "\x1b[1;38;2;130;190;255m",
  clock: "\x1b[38;2;125;145;174m",
  key: "\x1b[38;2;70;210;255m",
  keyWide: "\x1b[38;2;165;135;255m",
} as const;

// ─── Text helpers ─────────────────────────────────────────────────────
export function color(str: string, c: string): string {
  return c + str + R;
}

export function green(s: string): string {
  return color(s, C.green);
}

export function red(s: string): string {
  return color(s, C.red);
}

export function yellow(s: string): string {
  return color(s, C.yellow);
}

export function muted(s: string): string {
  return color(s, C.muted);
}

export function accent(s: string): string {
  return color(s, C.accent);
}

export function bold(s: string): string {
  return B + s + R;
}

export function dim(s: string): string {
  return D + s + R;
}

export function truncate(s: string, n: number): string {
  if (visibleLength(s) <= n) return s;
  return sliceVisible(s, n - 1) + "…";
}

// ─── ANSI-aware measurement ───────────────────────────────────────────
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, "");
}

export function visibleLength(s: string): number {
  return stripAnsi(s).length;
}

/** Slice the first `n` visible characters, keeping ANSI codes intact. */
export function sliceVisible(s: string, n: number): string {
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
export function moduleHeader(title: string, subtitle = ""): string {
  const lines = [`${OCEAN.title}  ${title}${R}`];
  if (subtitle) lines.push(`${OCEAN.clock}  ${subtitle}${R}`);
  return lines.join("\n");
}

// ─── Table renderer ───────────────────────────────────────────────────
// Renders an aligned table with a bold accent header and a dim separator.
// Cells may contain ANSI codes (e.g. colorized values built with the
// helpers above); column widths are measured by visible length.
//
//   table({
//     columns: [
//       { header: "#", align: "right" },
//       { header: "SYMBOL" },
//       { header: "PRICE CHG", align: "right" },
//     ],
//     rows: [
//       ["01", "BTCUSDT", green("+1.23%")],
//     ],
//   });
export type Align = "left" | "right";

export interface TableColumn {
  header: string;
  align?: Align;
  maxWidth?: number;
}

export interface TableOptions {
  columns: TableColumn[];
  rows: string[][];
  gutter?: number;
  indent?: string;
}

export function table(options: TableOptions): string {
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
    if (col.maxWidth !== undefined) w = Math.min(w, col.maxWidth);
    return w;
  });

  const renderCell = (cell: string, ci: number): string => {
    const col = columns[ci];
    const max = widths[ci];
    let text = cell;
    if (col.maxWidth !== undefined && visibleLength(text) > col.maxWidth) {
      text = truncate(text, col.maxWidth);
    }
    const len = visibleLength(text);
    if (col.align === "right") return " ".repeat(Math.max(0, max - len)) + text;
    return text + " ".repeat(Math.max(0, max - len));
  };

  const headerLine =
    indent +
    bold(
      columns
        .map((col, ci) => renderCell(col.header, ci))
        .join(gap)
    );
  const sepLine =
    indent +
    dim(
      widths.map((w) => "─".repeat(w)).join(gap)
    );
  const bodyLines = rows.map(
    (row) =>
      indent + row.map((cell, ci) => renderCell(cell, ci)).join(gap)
  );

  return [headerLine, sepLine, ...bodyLines].join("\n");
}

// ─── Value colorizers (shared conventions) ────────────────────────────
// Price/change: green when >= 0, red when < 0. Pass the already formatted
// string plus the raw number so the sign and the color always agree.
export function changeColored(formatted: string, value: number): string {
  return value >= 0 ? green(formatted) : red(formatted);
}

/** Ratio / volume multiple: accent when notable (>= 2x), plain otherwise. */
export function ratioColored(formatted: string, value: number): string {
  return value >= 2 ? accent(formatted) : formatted;
}

// ─── Live progress ────────────────────────────────────────────────────
// One-line progress for per-symbol fetch loops: rewrites the same line
// while the loop runs, so a long fetch feels alive instead of frozen.
// On a TTY the line updates in place (\r + clear-to-EOL); when output is
// piped it falls back to one dim line per call so logs stay readable.
let progressActive = false;

export function progress(current: number, total: number, label: string): void {
  const line = `  ${current}/${total} ${label}`;
  if (process.stdout.isTTY) {
    process.stdout.write(`\r\x1b[K${dim(line)}`);
  } else {
    console.log(dim(line));
  }
  progressActive = true;
}

/** End a live progress line (moves to the next line on a TTY). No-op if none is open. */
export function progressDone(): void {
  if (process.stdout.isTTY && progressActive) {
    process.stdout.write("\n");
  }
  progressActive = false;
}
