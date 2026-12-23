export type ControlOp = ";" | "&&" | "||";

export interface WordPart {
  text: string;
  expand: boolean;
}

export interface ParsedWord {
  parts: WordPart[];
  globbable: boolean;
  tildeEligible: boolean;
  raw: string;
}

export interface Redirect {
  fd: 1 | 2;
  op: ">" | ">>" | "<";
  target?: ParsedWord;
  dupStdout?: boolean;
  raw: string;
}

export interface ParsedCommand {
  words: ParsedWord[];
  redirects: Redirect[];
}

export interface ParsedPipeline {
  stages: ParsedCommand[];
  control: ControlOp;
}

export interface ParseResult {
  pipelines: ParsedPipeline[];
  error?: string;
}

export interface ExpandContext {
  env: Record<string, string>;
  home: string;
  lastExitCode: number;
}

const MAX_PARSE_LENGTH = 8000;

function appendPart(parts: WordPart[], text: string, expand: boolean) {
  if (!text) return;
  const last = parts[parts.length - 1];
  if (last && last.expand === expand) last.text += text;
  else parts.push({ text, expand });
}

function readDollar(
  input: string,
  start: number,
): { raw: string; end: number } | null {
  if (input[start] !== "$") return null;
  const next = input[start + 1];
  if (!next) return null;
  if (next === "?") return { raw: "$?", end: start + 2 };
  if (next === "$") return { raw: "$$", end: start + 2 };
  if (next === "{") {
    const end = input.indexOf("}", start + 2);
    if (end === -1) return null;
    const body = input.slice(start + 2, end);
    if (/^[A-Za-z_][A-Za-z0-9_]*(?::?-.*)?$/s.test(body))
      return { raw: input.slice(start, end + 1), end: end + 1 };
    return null;
  }
  const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(input.slice(start + 1));
  if (!match) return null;
  return { raw: "$" + match[0], end: start + 1 + match[0].length };
}

export function parseShellLine(input: string): ParseResult {
  if (input.length > MAX_PARSE_LENGTH)
    return { pipelines: [], error: "command line too long" };

  const pipelines: ParsedPipeline[] = [];
  let stages: ParsedCommand[] = [];
  let words: ParsedWord[] = [];
  let redirects: Redirect[] = [];
  let parts: WordPart[] = [];
  let started = false;
  let globbable = false;
  let tildeEligible = false;
  let raw = "";
  let wordIndex = 0;
  let pendingRedirect: Redirect | null = null;
  let nextControl: ControlOp = ";";
  let lastToken: "none" | "word" | "redirect" | "pipe" | "control" = "none";
  let quote: "'" | '"' | null = null;

  const fail = (error: string): ParseResult => ({ pipelines: [], error });

  const finishWord = () => {
    if (!started) return;
    const word: ParsedWord = {
      parts: parts.length ? parts : [{ text: "", expand: false }],
      globbable,
      tildeEligible,
      raw,
    };
    if (pendingRedirect) {
      pendingRedirect.target = word;
      redirects.push(pendingRedirect);
      pendingRedirect = null;
      lastToken = "redirect";
    } else {
      words.push(word);
      lastToken = "word";
    }
    wordIndex += 1;
    parts = [];
    started = false;
    globbable = false;
    tildeEligible = false;
    raw = "";
  };

  const assertNoPendingRedirect = (): ParseResult | null => {
    if (pendingRedirect)
      return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
    return null;
  };

  const finishCommand = () => {
    finishWord();
    stages.push({ words, redirects });
    words = [];
    redirects = [];
  };

  const finishPipeline = (control: ControlOp): ParseResult | null => {
    finishWord();
    if (pendingRedirect)
      return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
    if (words.length === 0 && redirects.length === 0 && stages.length === 0)
      return fail("syntax error: empty command");
    finishCommand();
    pipelines.push({ stages, control: nextControl });
    stages = [];
    nextControl = control;
    lastToken = "control";
    return null;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;

    if (quote === "'") {
      raw += ch;
      if (ch === "'") quote = null;
      else appendPart(parts, ch, false);
      continue;
    }

    if (quote === '"') {
      raw += ch;
      if (ch === '"') {
        quote = null;
        continue;
      }
      if (ch === "\\") {
        const next = input[i + 1];
        if (next && ['"', "\\", "$", "`", "\n"].includes(next)) {
          i += 1;
          raw += next;
          if (next !== "\n") appendPart(parts, next, false);
          started = true;
        } else {
          appendPart(parts, "\\", false);
          started = true;
        }
        continue;
      }
      if (ch === "$") {
        const expansion = readDollar(input, i);
        if (expansion) {
          raw += expansion.raw;
          appendPart(parts, expansion.raw, true);
          i = expansion.end - 1;
          started = true;
          continue;
        }
      }
      appendPart(parts, ch, false);
      started = true;
      continue;
    }

    if (ch === "\\") {
      const next = input[i + 1];
      if (next === "\n") {
        i += 1;
        continue;
      }
      if (next !== undefined) {
        i += 1;
        if (!started) {
          started = true;
          wordIndex = 0;
        }
        raw += "\\" + next;
        appendPart(parts, next, false);
      }
      continue;
    }

    if (ch === "'") {
      quote = "'";
      if (!started) started = true;
      raw += ch;
      continue;
    }
    if (ch === '"') {
      quote = '"';
      if (!started) started = true;
      raw += ch;
      continue;
    }

    if (ch === " " || ch === "\t") {
      finishWord();
      continue;
    }
    if (ch === "\n") {
      finishWord();
      if (pendingRedirect)
        return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
      if (words.length || redirects.length || stages.length) {
        const err = finishPipeline(";");
        if (err) return err;
        lastToken = "control";
      }
      continue;
    }

    if (ch === "|") {
      finishWord();
      if (pendingRedirect)
        return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
      if (input[i + 1] === "|") {
        if (
          words.length === 0 &&
          redirects.length === 0 &&
          stages.length === 0 &&
          pipelines.length === 0
        )
          return fail("syntax error near unexpected token `||'");
        if (words.length === 0 && redirects.length === 0 && stages.length > 0) {
          // || after pipeline is valid control operator
          const err = finishPipeline("||");
          if (err) return err;
          i += 1;
          continue;
        }
        if (words.length === 0 && redirects.length === 0)
          return fail("syntax error near unexpected token `||'");
        const err = finishPipeline("||");
        if (err) return err;
        i += 1;
        continue;
      }
      if (words.length === 0 && redirects.length === 0)
        return fail("syntax error near unexpected token `|'");
      finishCommand();
      if (words.length === 0 && redirects.length === 0) {
        // after finishCommand stages got a stage; ensure not trailing at EOF later
      }
      lastToken = "pipe";
      continue;
    }

    if (ch === "&") {
      finishWord();
      if (pendingRedirect)
        return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
      if (input[i + 1] === "&") {
        if (words.length === 0 && redirects.length === 0)
          return fail("syntax error near unexpected token `&&'");
        const err = finishPipeline("&&");
        if (err) return err;
        i += 1;
        lastToken = "control";
        continue;
      }
      return fail("background jobs are not supported");
    }

    if (ch === ";") {
      finishWord();
      if (pendingRedirect)
        return fail(`syntax error: missing target for ${pendingRedirect.raw}`);
      if (words.length === 0 && redirects.length === 0)
        return fail("syntax error near unexpected token `;'");
      const err = finishPipeline(";");
      if (err) return err;
      lastToken = "control";
      continue;
    }

    // Redirects: only recognized at a token boundary.
    const isBoundary = !started;
    if (isBoundary && ch === "2" && input[i + 1] === ">") {
      if (input.slice(i, i + 4) === "2>&1") {
        redirects.push({ fd: 2, op: ">", dupStdout: true, raw: "2>&1" });
        i += 3;
        lastToken = "redirect";
        continue;
      }
      const op = input[i + 2] === ">" ? ">>" : ">";
      pendingRedirect = { fd: 2, op, raw: "2" + op };
      i += op.length;
      continue;
    }
    if (isBoundary && (ch === ">" || ch === "<")) {
      const op = ch === ">" && input[i + 1] === ">" ? ">>" : ch;
      if (op === "<" && input[i + 1] === "<")
        return fail("here-documents are not supported");
      pendingRedirect = {
        fd: 1,
        op: op as ">" | ">>" | "<",
        raw: op,
      };
      i += op.length - 1;
      continue;
    }

    if (ch === "$") {
      const expansion = readDollar(input, i);
      if (expansion) {
        if (!started) started = true;
        raw += expansion.raw;
        appendPart(parts, expansion.raw, true);
        i = expansion.end - 1;
        continue;
      }
    }

    if (!started) {
      started = true;
      tildeEligible = ch === "~";
      wordIndex = 0;
    }
    if (ch === "*" || ch === "?" || ch === "[") globbable = true;
    raw += ch;
    appendPart(parts, ch, false);
  }

  if (quote)
    return fail(
      `syntax error: unterminated ${quote === "'" ? "single" : "double"} quote`,
    );
  finishWord();
  if (pendingRedirect)
    return fail(`syntax error: missing target for ${pendingRedirect.raw}`);

  if (words.length || redirects.length || stages.length) {
    if (lastToken === "pipe")
      return fail("syntax error near unexpected token `|'");
    finishCommand();
    pipelines.push({ stages, control: nextControl });
    lastToken = "word";
  }
  if (lastToken === "pipe" || lastToken === "control")
    return fail("syntax error: unexpected end of command");

  return { pipelines };
}

export function expandVariables(text: string, ctx: ExpandContext): string {
  return text.replace(
    /\$(?:(\?)|(\$)|\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}]*))?\}|([A-Za-z_][A-Za-z0-9_]*))/g,
    (
      match,
      question: string | undefined,
      pid: string | undefined,
      braceName: string | undefined,
      fallback: string | undefined,
      plainName: string | undefined,
    ) => {
      if (question) return String(ctx.lastExitCode);
      if (pid) return "1";
      const name = plainName ?? braceName ?? "";
      const value = ctx.env[name];
      if (value !== undefined) return value;
      return fallback ?? "";
    },
  );
}

export function expandWord(word: ParsedWord, ctx: ExpandContext): string {
  let out = "";
  for (const part of word.parts) {
    out += part.expand ? expandVariables(part.text, ctx) : part.text;
  }
  if (word.tildeEligible) {
    if (out === "~") out = ctx.home;
    else if (out.startsWith("~/")) out = ctx.home + out.slice(1);
  }
  return out;
}

export function parseSimpleWords(input: string): ParsedWord[] {
  const result = parseShellLine(input);
  if (result.error) return [];
  return result.pipelines[0]?.stages[0]?.words ?? [];
}

export function quoteArg(arg: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(arg)) return arg;
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}
