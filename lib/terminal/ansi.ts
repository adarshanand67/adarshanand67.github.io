export interface AnsiStyle {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
  strike?: boolean;
}

export interface AnsiSpan {
  text: string;
  style: AnsiStyle;
}

const STANDARD_NAMES = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright-black",
  "bright-red",
  "bright-green",
  "bright-yellow",
  "bright-blue",
  "bright-magenta",
  "bright-cyan",
  "bright-white",
] as const;

const COLOR_RE = /\x1b\[([0-9;:]*)m/;
const ESCAPE_RE =
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

export function color256(index: number): string {
  if (!Number.isFinite(index) || index < 0) return "var(--ansi-white)";
  const n = Math.floor(index);
  if (n < 16) return `var(--ansi-${STANDARD_NAMES[n]})`;
  if (n < 232) {
    const value = n - 16;
    const r = Math.floor(value / 36);
    const g = Math.floor((value % 36) / 6);
    const b = value % 6;
    const channel = (c: number) => (c === 0 ? 0 : 55 + c * 40);
    return `rgb(${channel(r)}, ${channel(g)}, ${channel(b)})`;
  }
  const grey = 8 + (n - 232) * 10;
  return `rgb(${grey}, ${grey}, ${grey})`;
}

function applyCodes(style: AnsiStyle, codesRaw: number[]): AnsiStyle {
  const codes = codesRaw.length ? codesRaw : [0];
  let next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i]!;
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 3) next.italic = true;
    else if (code === 4) next.underline = true;
    else if (code === 7) next.inverse = true;
    else if (code === 9) next.strike = true;
    else if (code === 22) {
      next.bold = false;
      next.dim = false;
    } else if (code === 23) next.italic = false;
    else if (code === 24) next.underline = false;
    else if (code === 27) next.inverse = false;
    else if (code === 29) next.strike = false;
    else if (code >= 30 && code <= 37)
      next.fg = `var(--ansi-${STANDARD_NAMES[code - 30]})`;
    else if (code === 38 || code === 48) {
      const mode = codes[i + 1];
      const target = code === 38 ? "fg" : "bg";
      if (mode === 5 && codes[i + 2] !== undefined) {
        next[target] = color256(codes[i + 2]!);
        i += 2;
      } else if (mode === 2 && codes[i + 4] !== undefined) {
        const clamp = (v: number) => Math.max(0, Math.min(255, Math.floor(v)));
        next[target] =
          `rgb(${clamp(codes[i + 2]!)}, ${clamp(codes[i + 3]!)}, ${clamp(codes[i + 4]!)})`;
        i += 4;
      } else {
        i += 1;
      }
    } else if (code === 39) next.fg = undefined;
    else if (code >= 40 && code <= 47)
      next.bg = `var(--ansi-${STANDARD_NAMES[code - 40]})`;
    else if (code === 49) next.bg = undefined;
    else if (code >= 90 && code <= 97)
      next.fg = `var(--ansi-${STANDARD_NAMES[code - 90 + 8]})`;
    else if (code >= 100 && code <= 107)
      next.bg = `var(--ansi-${STANDARD_NAMES[code - 100 + 8]})`;
  }
  return next;
}

export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;:]*m/g, "").replace(ESCAPE_RE, "");
}

export function visibleLength(text: string): number {
  return stripAnsi(text).length;
}

export function parseAnsi(text: string): AnsiSpan[] {
  if (!text) return [];
  const spans: AnsiSpan[] = [];
  let cursor = 0;
  let style: AnsiStyle = {};

  const pushText = (value: string) => {
    if (!value) return;
    const clean = value.replace(ESCAPE_RE, "");
    if (!clean) return;
    const last = spans[spans.length - 1];
    if (last && sameStyle(last.style, style)) last.text += clean;
    else spans.push({ text: clean, style });
  };

  while (cursor < text.length) {
    const rest = text.slice(cursor);
    const match = COLOR_RE.exec(rest);
    if (!match || match.index === undefined) {
      pushText(rest);
      break;
    }
    if (match.index > 0) pushText(rest.slice(0, match.index));
    const codes = match[1]
      ? match[1]
          .split(";")
          .flatMap((part) => part.split(":"))
          .map((part) => Number.parseInt(part || "0", 10))
          .filter((n) => Number.isFinite(n))
      : [];
    style = applyCodes(style, codes);
    cursor += match.index + match[0].length;
  }
  return spans;
}

function sameStyle(a: AnsiStyle, b: AnsiStyle) {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    !!a.bold === !!b.bold &&
    !!a.dim === !!b.dim &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.inverse === !!b.inverse &&
    !!a.strike === !!b.strike
  );
}

export function styleToCss(style: AnsiStyle): Record<string, string> {
  const css: Record<string, string> = {};
  const fg = style.fg ?? "var(--ansi-fg)";
  const bg = style.bg;
  if (style.inverse) {
    css.color = bg ?? "var(--ansi-bg)";
    css.background = fg;
  } else {
    if (style.fg) css.color = style.fg;
    if (style.bg) css.background = style.bg;
  }
  if (style.bold) css.fontWeight = "700";
  if (style.dim) css.opacity = "0.65";
  if (style.italic) css.fontStyle = "italic";
  if (style.underline || style.strike) {
    const lines: string[] = [];
    if (style.underline) lines.push("underline");
    if (style.strike) lines.push("line-through");
    css.textDecoration = lines.join(" ");
  }
  return css;
}
