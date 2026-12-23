import { basename } from "./fs";
import type { CommandResult, ShellContext } from "./types";

export function nl(text: string) {
  return text.endsWith("\n") ? text : text + "\n";
}

export function ok(stdout = ""): CommandResult {
  return { stdout: stdout ? nl(stdout) : "", code: 0 };
}

export function okRaw(stdout: string): CommandResult {
  return { stdout, code: 0 };
}

export function fail(stderr: string, code = 1): CommandResult {
  return { stderr: nl(stderr), code };
}

export function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
}

export function authRead(
  ctx: ShellContext,
  abs: string,
  display: string,
): { content?: string; error?: string; code?: number } {
  if (
    basename(abs) === ".root_flag" &&
    abs.startsWith(ctx.state.home + "/") &&
    !ctx.state.isRoot
  ) {
    return { error: `${display}: Permission denied`, code: 1 };
  }
  const node = ctx.fs.get(abs);
  if (!node) return { error: `${display}: No such file or directory`, code: 1 };
  if (node.type === "dir")
    return { error: `${display}: Is a directory`, code: 1 };
  let content = node.content;
  const name = basename(abs);
  if (name.startsWith(".") && /^[A-Za-z0-9+/=\s]+$/.test(content)) {
    try {
      const decoded = atob(content.trim());
      if (decoded) content = decoded;
    } catch {
      // keep raw content if it is not valid base64
    }
  }
  return { content };
}

export interface InputItem {
  name: string;
  content: string;
}

export function collectInputs(
  ctx: ShellContext,
  paths: string[],
): { items: InputItem[]; errors: string[]; code: number } {
  if (paths.length === 0) {
    return { items: [{ name: "-", content: ctx.stdin }], errors: [], code: 0 };
  }
  const items: InputItem[] = [];
  const errors: string[] = [];
  let code = 0;
  for (const path of paths) {
    if (path === "-") {
      items.push({ name: "-", content: ctx.stdin });
      continue;
    }
    const abs = ctx.fs.resolve(ctx.state.cwd, path);
    const read = authRead(ctx, abs, path);
    if (read.error) {
      errors.push(read.error);
      code = read.code ?? 1;
    } else if (read.content !== undefined) {
      items.push({ name: path, content: read.content });
    }
  }
  return { items, errors, code };
}

export function evaluateMath(expression: string): number {
  const tokens: Array<string | number> = [];
  let i = 0;
  const src = expression.trim();
  if (!src) throw new Error("empty expression");
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let end = i;
      while (end < src.length && /[0-9.]/.test(src[end]!)) end++;
      const raw = src.slice(i, end);
      if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))
        throw new Error("invalid number");
      tokens.push(Number(raw));
      i = end;
      continue;
    }
    if ("+-*/%^()".includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    throw new Error(`unexpected token: ${ch}`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parsePrimary = (): number => {
    const token = consume();
    if (typeof token === "number") return token;
    if (token === "(") {
      const value = parseExpression();
      if (consume() !== ")") throw new Error("missing )");
      return value;
    }
    if (token === "-") return -parsePrimary();
    if (token === "+") return parsePrimary();
    throw new Error("unexpected token");
  };

  const parsePower = (): number => {
    const base = parsePrimary();
    if (peek() === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseTerm = (): number => {
    let value = parsePower();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = consume();
      const rhs = parsePower();
      if ((op === "/" || op === "%") && rhs === 0)
        throw new Error("division by zero");
      value = op === "*" ? value * rhs : op === "/" ? value / rhs : value % rhs;
    }
    return value;
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const rhs = parseTerm();
      value = op === "+" ? value + rhs : value - rhs;
    }
    return value;
  };

  const result = parseExpression();
  if (pos !== tokens.length) throw new Error("unexpected token");
  if (!Number.isFinite(result)) throw new Error("result is not finite");
  return result;
}

export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeBase64(text: string): string {
  const binary = atob(text.replace(/\s+/g, ""));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function expandEscapes(text: string): string {
  return text.replace(/\\(n|t|\\|r|a|b|f|v|e)/g, (_, code: string) => {
    const map: Record<string, string> = {
      n: "\n",
      t: "\t",
      "\\": "\\",
      r: "\r",
      a: "\x07",
      b: "\b",
      f: "\f",
      v: "\v",
      e: "\x1b",
    };
    return map[code] ?? code;
  });
}
