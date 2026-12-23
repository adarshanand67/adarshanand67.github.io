import {
  collectInputs,
  decodeBase64,
  encodeBase64,
  fail,
  ok,
  okRaw,
  splitLines,
} from "./command-utils";
import type { CommandDef, CommandResult, ShellContext } from "./types";

function parseFlags(
  args: string[],
  allowed: string,
): { flags: Set<string>; rest: string[]; unknown?: string } {
  const flags = new Set<string>();
  const rest: string[] = [];
  let parsing = true;
  for (const arg of args) {
    if (parsing && arg === "--") {
      parsing = false;
      continue;
    }
    if (
      parsing &&
      arg.startsWith("-") &&
      arg.length > 1 &&
      !/^-\d+$/.test(arg)
    ) {
      for (const ch of arg.slice(1)) {
        if (!allowed.includes(ch)) return { flags, rest, unknown: arg };
        flags.add(ch);
      }
    } else rest.push(arg);
  }
  return { flags, rest };
}

function errorsToResult(
  stdout: string,
  errors: string[],
  code = errors.length ? 1 : 0,
): CommandResult {
  return {
    stdout: stdout ? (stdout.endsWith("\n") ? stdout : stdout + "\n") : "",
    stderr: errors.length ? errors.map((e) => e + "\n").join("") : "",
    code,
  };
}

function readItems(ctx: ShellContext, paths: string[]) {
  return collectInputs(ctx, paths);
}

const headCmd: CommandDef = {
  name: "head",
  description: "Output the first lines of files or stdin",
  usage: "head [-n count] [file ...]",
  category: "text",
  execute: (ctx) => {
    let count = 10;
    const files: string[] = [];
    for (let i = 0; i < ctx.args.length; i++) {
      const arg = ctx.args[i]!;
      if (arg === "-n") {
        const value = Number(ctx.args[++i]);
        if (!Number.isFinite(value)) return fail("head: invalid line count");
        count = Math.max(0, Math.floor(value));
      } else if (/^-\d+$/.test(arg)) count = Number(arg.slice(1));
      else if (arg.startsWith("-") && arg !== "-")
        return fail(`head: invalid option: ${arg}`);
      else files.push(arg);
    }
    const { items, errors } = readItems(ctx, files);
    const blocks: string[] = [];
    for (const item of items) {
      const lines = splitLines(item.content).slice(0, count);
      const body = lines.join("\n");
      blocks.push(
        items.length > 1 && files.length
          ? `==> ${item.name} <==\n${body}`
          : body,
      );
    }
    return errorsToResult(blocks.filter(Boolean).join("\n"), errors);
  },
};

const tailCmd: CommandDef = {
  name: "tail",
  description: "Output the last lines of files or stdin",
  usage: "tail [-n count] [file ...]",
  category: "text",
  execute: (ctx) => {
    let count = 10;
    const files: string[] = [];
    for (let i = 0; i < ctx.args.length; i++) {
      const arg = ctx.args[i]!;
      if (arg === "-n") {
        const value = Number(ctx.args[++i]);
        if (!Number.isFinite(value)) return fail("tail: invalid line count");
        count = Math.max(0, Math.floor(value));
      } else if (/^-\d+$/.test(arg)) count = Number(arg.slice(1));
      else if (arg.startsWith("-") && arg !== "-")
        return fail(`tail: invalid option: ${arg}`);
      else files.push(arg);
    }
    const { items, errors } = readItems(ctx, files);
    const blocks: string[] = [];
    for (const item of items) {
      const all = splitLines(item.content);
      const lines =
        count === 0 ? [] : all.slice(Math.max(0, all.length - count));
      const body = lines.join("\n");
      blocks.push(
        items.length > 1 && files.length
          ? `==> ${item.name} <==\n${body}`
          : body,
      );
    }
    return errorsToResult(blocks.filter(Boolean).join("\n"), errors);
  },
};

const wcCmd: CommandDef = {
  name: "wc",
  description: "Count lines, words, and bytes",
  usage: "wc [-lwc] [file ...]",
  category: "text",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "lwc");
    if (parsed.unknown) return fail(`wc: invalid option: ${parsed.unknown}`);
    const selected = ["l", "w", "c"].filter((f) => parsed.flags.has(f));
    const active = selected.length ? selected : ["l", "w", "c"];
    const { items, errors } = readItems(ctx, parsed.rest);
    const rows: string[] = [];
    const totals: Record<string, number> = { l: 0, w: 0, c: 0 };
    const format = (counts: Record<string, number>, name?: string) => {
      const cols = active.map((f) => String(counts[f] ?? 0).padStart(7));
      return name ? `${cols.join(" ")} ${name}` : cols.join(" ");
    };
    for (const item of items) {
      const counts = {
        l: (item.content.match(/\n/g) ?? []).length,
        w: item.content.trim() ? item.content.trim().split(/\s+/).length : 0,
        c: item.content.length,
      };
      totals.l += counts.l;
      totals.w += counts.w;
      totals.c += counts.c;
      rows.push(format(counts, item.name === "-" ? undefined : item.name));
    }
    if (items.length > 1) rows.push(format(totals, "total"));
    return errorsToResult(rows.join("\n"), errors);
  },
};

const grepCmd: CommandDef = {
  name: "grep",
  description: "Search text using regular expressions",
  usage: "grep [-invclFh] pattern [file ...]",
  category: "text",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "invclFh");
    if (parsed.unknown) return fail(`grep: invalid option: ${parsed.unknown}`);
    let pattern = parsed.rest[0];
    let files = parsed.rest.slice(1);
    if (pattern === "-e") {
      pattern = parsed.rest[1];
      files = parsed.rest.slice(2);
    }
    if (pattern === undefined)
      return fail("usage: grep [-invclFh] pattern [file ...]");
    let regex: RegExp;
    try {
      regex = new RegExp(
        parsed.flags.has("F")
          ? pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          : pattern,
        parsed.flags.has("i") ? "i" : "",
      );
    } catch {
      return fail(`grep: invalid regular expression: ${pattern}`, 2);
    }
    const { items, errors, code } = readItems(ctx, files);
    const multiple = items.length > 1;
    const showName = multiple && !parsed.flags.has("h");
    const lines: string[] = [];
    let matchedAnything = false;
    for (const item of items) {
      const selected: Array<{ line: string; no: number }> = [];
      splitLines(item.content).forEach((line, idx) => {
        const isMatch = regex.test(line);
        if (parsed.flags.has("v") ? !isMatch : isMatch)
          selected.push({ line, no: idx + 1 });
      });
      if (selected.length) matchedAnything = true;
      const prefix = showName
        ? `${item.name === "-" ? "(standard input)" : item.name}:`
        : "";
      if (parsed.flags.has("l")) {
        if (selected.length)
          lines.push(item.name === "-" ? "(standard input)" : item.name);
      } else if (parsed.flags.has("c")) {
        lines.push(`${prefix}${selected.length}`);
      } else {
        for (const entry of selected) {
          lines.push(
            `${prefix}${parsed.flags.has("n") ? `${entry.no}:` : ""}${entry.line}`,
          );
        }
      }
    }
    return {
      stdout: lines.length ? lines.join("\n") + "\n" : "",
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code: errors.length ? code || 1 : matchedAnything ? 0 : 1,
    };
  },
};

const sortCmd: CommandDef = {
  name: "sort",
  description: "Sort lines of text",
  usage: "sort [-rnuf] [file ...]",
  category: "text",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "rnuf");
    if (parsed.unknown) return fail(`sort: invalid option: ${parsed.unknown}`);
    const { items, errors } = readItems(ctx, parsed.rest);
    if (errors.length && !items.length) return fail(errors[0]!);
    let lines = items.flatMap((item) => splitLines(item.content));
    if (parsed.flags.has("f")) lines = lines.map((l) => l.toLowerCase());
    lines.sort((a, b) => {
      if (parsed.flags.has("n"))
        return (parseFloat(a) || 0) - (parseFloat(b) || 0);
      return a.localeCompare(b);
    });
    if (parsed.flags.has("u")) lines = [...new Set(lines)];
    if (parsed.flags.has("r")) lines.reverse();
    return errorsToResult(lines.join("\n"), errors);
  },
};

const uniqCmd: CommandDef = {
  name: "uniq",
  description: "Filter adjacent duplicate lines",
  usage: "uniq [-cdu] [file]",
  category: "text",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "cdu");
    if (parsed.unknown) return fail(`uniq: invalid option: ${parsed.unknown}`);
    const { items, errors } = readItems(ctx, parsed.rest.slice(0, 1));
    const lines = items.flatMap((item) => splitLines(item.content));
    const rows: string[] = [];
    let i = 0;
    while (i < lines.length) {
      let count = 1;
      while (i + count < lines.length && lines[i + count] === lines[i]) count++;
      const include = parsed.flags.has("d")
        ? count > 1
        : parsed.flags.has("u")
          ? count === 1
          : true;
      if (include)
        rows.push(
          parsed.flags.has("c")
            ? `${String(count).padStart(7)} ${lines[i]}`
            : lines[i]!,
        );
      i += count;
    }
    return errorsToResult(rows.join("\n"), errors);
  },
};

function parseFieldList(spec: string): number[] {
  const fields: number[] = [];
  for (const part of spec.split(",")) {
    const range = part.split("-").map((v) => Number(v));
    if (
      range.length === 2 &&
      range.every((n) => Number.isInteger(n) && n > 0)
    ) {
      for (let n = range[0]!; n <= range[1]!; n++) fields.push(n);
    } else if (
      range.length === 1 &&
      Number.isInteger(range[0]) &&
      range[0]! > 0
    ) {
      fields.push(range[0]!);
    } else {
      return [];
    }
  }
  return fields;
}

const cutCmd: CommandDef = {
  name: "cut",
  description: "Select fields from each line",
  usage: "cut -d delim -f fields [file ...]",
  category: "text",
  execute: (ctx) => {
    let delim = "\t";
    let fieldSpec = "";
    const files: string[] = [];
    for (let i = 0; i < ctx.args.length; i++) {
      const arg = ctx.args[i]!;
      if (arg === "-d") delim = ctx.args[++i] ?? "";
      else if (arg.startsWith("-d") && arg.length > 2) delim = arg.slice(2);
      else if (arg === "-f") fieldSpec = ctx.args[++i] ?? "";
      else if (arg.startsWith("-f") && arg.length > 2) fieldSpec = arg.slice(2);
      else if (arg.startsWith("-") && arg !== "-")
        return fail(`cut: invalid option: ${arg}`);
      else files.push(arg);
    }
    if (!delim) return fail("cut: delimiter must not be empty");
    const fields = parseFieldList(fieldSpec);
    if (!fields.length) return fail("cut: valid -f field list is required");
    const { items, errors } = readItems(ctx, files);
    const lines: string[] = [];
    for (const item of items) {
      for (const line of splitLines(item.content)) {
        const parts = line.split(delim);
        lines.push(fields.map((f) => parts[f - 1] ?? "").join(delim));
      }
    }
    return errorsToResult(lines.join("\n"), errors);
  },
};

function expandCharSet(set: string): string[] {
  const chars: string[] = [];
  for (let i = 0; i < set.length; i++) {
    if (set[i + 1] === "-" && set[i + 2] !== undefined) {
      const start = set.charCodeAt(i);
      const end = set.charCodeAt(i + 2);
      for (let c = start; c <= end; c++) chars.push(String.fromCharCode(c));
      i += 2;
    } else chars.push(set[i]!);
  }
  return chars;
}

const trCmd: CommandDef = {
  name: "tr",
  description: "Translate or delete characters in stdin",
  usage: "tr [-d] set1 [set2]",
  category: "text",
  execute: (ctx) => {
    let deleteMode = false;
    const rest: string[] = [];
    for (const arg of ctx.args) {
      if (arg === "-d") deleteMode = true;
      else rest.push(arg);
    }
    if (!rest[0]) return fail("usage: tr [-d] set1 [set2]");
    const set1 = expandCharSet(rest[0]);
    const text = ctx.stdin;
    if (deleteMode) {
      const remove = new Set(set1);
      return okRaw([...text].filter((ch) => !remove.has(ch)).join(""));
    }
    if (!rest[1]) return fail("tr: missing set2");
    const set2 = expandCharSet(rest[1]);
    if (!set2.length) return fail("tr: set2 must not be empty");
    const map = new Map<string, string>();
    set1.forEach((ch, idx) =>
      map.set(ch, set2[Math.min(idx, set2.length - 1)]!),
    );
    return okRaw([...text].map((ch) => map.get(ch) ?? ch).join(""));
  },
};

const revCmd: CommandDef = {
  name: "rev",
  description: "Reverse each line",
  usage: "rev [file ...]",
  category: "text",
  execute: (ctx) => {
    const { items, errors } = readItems(ctx, ctx.args);
    const lines = items
      .flatMap((item) => splitLines(item.content))
      .map((line) => [...line].reverse().join(""));
    return errorsToResult(lines.join("\n"), errors);
  },
};

const nlCmd: CommandDef = {
  name: "nl",
  description: "Number lines",
  usage: "nl [file ...]",
  category: "text",
  execute: (ctx) => {
    const { items, errors } = readItems(ctx, ctx.args);
    const rows: string[] = [];
    let n = 1;
    for (const item of items)
      for (const line of splitLines(item.content))
        rows.push(`${String(n++).padStart(6)}\t${line}`);
    return errorsToResult(rows.join("\n"), errors);
  },
};

const teeCmd: CommandDef = {
  name: "tee",
  description: "Copy stdin to files and stdout",
  usage: "tee [-a] file ...",
  category: "text",
  execute: (ctx) => {
    let append = false;
    const files: string[] = [];
    for (const arg of ctx.args) {
      if (arg === "-a") append = true;
      else if (arg.startsWith("-") && arg !== "-")
        return fail(`tee: invalid option: ${arg}`);
      else files.push(arg);
    }
    const errors: string[] = [];
    for (const file of files) {
      const abs = ctx.fs.resolve(ctx.state.cwd, file);
      const res = ctx.fs.writeFile(abs, ctx.stdin, append);
      if (!res.ok) errors.push(`tee: ${file}: ${res.error}`);
    }
    return {
      stdout: ctx.stdin,
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code: errors.length ? 1 : 0,
    };
  },
};

const base64Cmd: CommandDef = {
  name: "base64",
  description: "Encode or decode base64",
  usage: "base64 [-d] [file ...]",
  category: "text",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "dD");
    if (parsed.unknown)
      return fail(`base64: invalid option: ${parsed.unknown}`);
    const { items, errors } = readItems(ctx, parsed.rest);
    const decode = parsed.flags.has("d") || parsed.flags.has("D");
    const outputs: string[] = [];
    for (const item of items) {
      try {
        outputs.push(
          decode
            ? decodeBase64(item.content).replace(/\n$/, "")
            : encodeBase64(item.content),
        );
      } catch {
        errors.push("base64: invalid input");
      }
    }
    return errorsToResult(outputs.join("\n"), errors);
  },
};

function passthrough(name: string, description: string): CommandDef {
  return {
    name,
    description,
    usage: `${name} [file ...]`,
    category: "text",
    hidden: name === "more",
    execute: (ctx) => {
      const { items, errors } = readItems(ctx, ctx.args);
      const stdout = items.map((item) => item.content).join("");
      return {
        stdout,
        stderr: errors.length ? errors.join("\n") + "\n" : "",
        code: errors.length ? 1 : 0,
      };
    },
  };
}

export const textCommands: CommandDef[] = [
  headCmd,
  tailCmd,
  wcCmd,
  grepCmd,
  sortCmd,
  uniqCmd,
  cutCmd,
  trCmd,
  revCmd,
  nlCmd,
  teeCmd,
  base64Cmd,
  passthrough("less", "View files (non-interactive pager)"),
  passthrough("more", "View files (non-interactive pager)"),
];
