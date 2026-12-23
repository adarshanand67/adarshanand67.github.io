import { siteConfig } from "@/lib/config";
import { directoryMap } from "@/lib/constants";
import { basename, dirname, joinPath } from "./fs";
import {
  authRead,
  collectInputs,
  expandEscapes,
  fail,
  humanSize,
  ok,
  okRaw,
  splitLines,
} from "./command-utils";
import type { CommandDef, CommandResult, ShellContext } from "./types";

const SITE_ROUTES: Record<string, string> = {
  ...directoryMap,
  music: "/music",
  uses: "/uses",
  now: "/now",
  projects: "/#projects",
  experience: "/#experience",
  home: "/",
};

const EXTERNAL_TARGETS: Record<string, string> = {
  github: `https://${siteConfig.contact.github}`,
  linkedin: `https://${siteConfig.contact.linkedin}`,
  email: `mailto:${siteConfig.contact.email}`,
  mail: `mailto:${siteConfig.contact.email}`,
};

function errorResult(errors: string[], code = 1): CommandResult {
  return { stderr: errors.map((e) => e + "\n").join(""), code };
}

function parseFlags(
  args: string[],
  allowed: string,
): { flags: Set<string>; rest: string[] } {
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
        if (!allowed.includes(ch)) {
          return { flags: new Set(["?"]), rest: [arg] };
        }
        flags.add(ch);
      }
    } else rest.push(arg);
  }
  return { flags, rest };
}

const pwdCmd: CommandDef = {
  name: "pwd",
  description: "Print the current working directory",
  usage: "pwd",
  category: "navigation",
  execute: ({ state }) => ok(state.cwd),
};

const cdCmd: CommandDef = {
  name: "cd",
  description: "Change the virtual working directory",
  usage: "cd [dir|-]",
  category: "navigation",
  execute: (ctx) => {
    const { args, fs, state } = ctx;
    if (args.length > 1) return fail("cd: too many arguments");
    let target = args[0] ?? "~";
    if (target === "-") {
      if (!state.previousCwd) return fail("cd: OLDPWD not set");
      target = state.previousCwd;
    }
    const abs = fs.resolve(state.cwd, target);
    const node = fs.get(abs);
    if (!node) return fail(`cd: ${target}: No such file or directory`);
    if (node.type !== "dir") return fail(`cd: ${target}: Not a directory`);
    state.previousCwd = state.cwd;
    state.cwd = abs;
    state.env.OLDPWD = state.previousCwd;
    state.env.PWD = abs;
    if (args[0] === "-") return ok(abs);
    return ok();
  },
};

const lsCmd: CommandDef = {
  name: "ls",
  description: "List directory contents",
  usage: "ls [-alhd1r] [path ...]",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "alhd1r");
    if (parsed.flags.has("?"))
      return fail(`ls: invalid option: ${parsed.rest[0]}`);
    const all = parsed.flags.has("a");
    const long = parsed.flags.has("l");
    const human = parsed.flags.has("h");
    const dirOnly = parsed.flags.has("d");
    const reverse = parsed.flags.has("r");
    const paths = parsed.rest.length ? parsed.rest : ["."];
    const outputs: string[] = [];
    const errors: string[] = [];
    let code = 0;

    for (const path of paths) {
      const abs = ctx.fs.resolve(ctx.state.cwd, path);
      const node = ctx.fs.get(abs);
      if (!node) {
        errors.push(`ls: ${path}: No such file or directory`);
        code = 1;
        continue;
      }
      if (paths.length > 1) outputs.push(`${path}:`);
      let entries: Array<{ name: string; type: "file" | "dir"; size: number }>;
      if (node.type === "file" || dirOnly) {
        entries = [
          {
            name: node.type === "file" ? basename(abs) : path,
            type: node.type,
            size:
              node.type === "file" ? node.content.length : ctx.fs.fileSize(abs),
          },
        ];
      } else {
        entries = ctx.fs.listDir(abs, all);
        if (all) {
          entries = [
            { name: ".", type: "dir", size: 0 },
            { name: "..", type: "dir", size: 0 },
            ...entries,
          ];
        }
      }
      if (reverse) entries = [...entries].reverse();
      if (long) {
        if (entries.length > 1 && !dirOnly)
          outputs.push(`total ${entries.length}`);
        for (const entry of entries) {
          const mode = entry.type === "dir" ? "drwxr-xr-x" : "-rw-r--r--";
          const size = human ? humanSize(entry.size) : String(entry.size);
          const suffix =
            entry.type === "dir" && entry.name !== "." && entry.name !== ".."
              ? "/"
              : "";
          outputs.push(
            `${mode}  1 adarsh  staff  ${size.padStart(6)}  ${entry.name}${suffix}`,
          );
        }
      } else {
        const names = entries.map(
          (e) =>
            e.name +
            (e.type === "dir" && all && !e.name.startsWith(".") ? "/" : ""),
        );
        outputs.push(names.join("  "));
      }
    }
    if (errors.length) outputs.push(...errors);
    const stdout = outputs.filter(Boolean).join("\n");
    return {
      stdout: stdout ? stdout + "\n" : "",
      stderr: "",
      code,
    };
  },
};

const catCmd: CommandDef = {
  name: "cat",
  description: "Print files or standard input",
  usage: "cat [-n] [file ...]",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "n");
    if (parsed.flags.has("?"))
      return fail(`cat: invalid option: ${parsed.rest[0]}`);
    const { items, errors, code } = collectInputs(ctx, parsed.rest);
    const numbered = parsed.flags.has("n");
    let lineNo = 1;
    let stdout = "";
    for (const item of items) {
      const lines = splitLines(item.content);
      if (item.content && lines.length === 0) lines.push("");
      for (const line of lines) {
        stdout += numbered
          ? `${String(lineNo++).padStart(6)}  ${line}\n`
          : line + "\n";
      }
      if (item.content && !item.content.endsWith("\n") && !numbered) {
        stdout = stdout.slice(0, -1);
      }
    }
    return {
      stdout,
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code,
    };
  },
};

const touchCmd: CommandDef = {
  name: "touch",
  description: "Create empty files",
  usage: "touch file ...",
  category: "files",
  execute: (ctx) => {
    if (!ctx.args.length) return fail("usage: touch file ...");
    const errors: string[] = [];
    for (const arg of ctx.args) {
      const abs = ctx.fs.resolve(ctx.state.cwd, arg);
      const res = ctx.fs.touch(abs);
      if (!res.ok) errors.push(`touch: ${arg}: ${res.error}`);
    }
    return errors.length ? errorResult(errors) : ok();
  },
};

const mkdirCmd: CommandDef = {
  name: "mkdir",
  description: "Create directories",
  usage: "mkdir [-p] dir ...",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "p");
    if (parsed.flags.has("?"))
      return fail(`mkdir: invalid option: ${parsed.rest[0]}`);
    if (!parsed.rest.length) return fail("usage: mkdir [-p] dir ...");
    const errors: string[] = [];
    for (const arg of parsed.rest) {
      const res = ctx.fs.mkdir(
        ctx.fs.resolve(ctx.state.cwd, arg),
        parsed.flags.has("p"),
      );
      if (!res.ok) errors.push(`mkdir: ${arg}: ${res.error}`);
    }
    return errors.length ? errorResult(errors) : ok();
  },
};

const rmCmd: CommandDef = {
  name: "rm",
  description: "Remove files or directories",
  usage: "rm [-rf] path ...",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "rf");
    if (parsed.flags.has("?"))
      return fail(`rm: invalid option: ${parsed.rest[0]}`);
    if (!parsed.rest.length) return fail("usage: rm [-rf] path ...");
    const recursive = parsed.flags.has("r") || parsed.flags.has("f");
    const errors: string[] = [];
    for (const arg of parsed.rest) {
      const abs = ctx.fs.resolve(ctx.state.cwd, arg);
      const res = ctx.fs.rm(abs, recursive);
      if (!res.ok) errors.push(`rm: ${arg}: ${res.error}`);
    }
    return errors.length ? errorResult(errors) : ok();
  },
};

const cpCmd: CommandDef = {
  name: "cp",
  description: "Copy files or directories",
  usage: "cp [-r] source dest",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "rR");
    if (parsed.flags.has("?"))
      return fail(`cp: invalid option: ${parsed.rest[0]}`);
    if (parsed.rest.length < 2) return fail("usage: cp [-r] source dest");
    const recursive = parsed.flags.has("r");
    const destArg = parsed.rest[parsed.rest.length - 1]!;
    const sources = parsed.rest.slice(0, -1);
    const destAbs = ctx.fs.resolve(ctx.state.cwd, destArg);
    if (sources.length > 1 && !ctx.fs.isDir(destAbs))
      return fail(`cp: target '${destArg}' is not a directory`);
    const errors: string[] = [];
    for (const src of sources) {
      const res = ctx.fs.copy(
        ctx.fs.resolve(ctx.state.cwd, src),
        destAbs,
        recursive,
      );
      if (!res.ok) errors.push(`cp: ${src}: ${res.error}`);
    }
    return errors.length ? errorResult(errors) : ok();
  },
};

const mvCmd: CommandDef = {
  name: "mv",
  description: "Move or rename files and directories",
  usage: "mv source dest",
  category: "files",
  execute: (ctx) => {
    if (ctx.args.length !== 2) return fail("usage: mv source dest");
    const [src, dest] = ctx.args as [string, string];
    const res = ctx.fs.move(
      ctx.fs.resolve(ctx.state.cwd, src),
      ctx.fs.resolve(ctx.state.cwd, dest),
    );
    return res.ok ? ok() : fail(`mv: ${src}: ${res.error}`);
  },
};

const echoCmd: CommandDef = {
  name: "echo",
  description: "Print arguments",
  usage: "echo [-ne] [text ...]",
  category: "text",
  execute: ({ args }) => {
    let noNewline = false;
    let escapes = false;
    let i = 0;
    while (i < args.length && /^-[neE]+$/.test(args[i]!)) {
      if (args[i]!.includes("n")) noNewline = true;
      if (args[i]!.includes("e")) escapes = true;
      i++;
    }
    let text = args.slice(i).join(" ");
    if (escapes) text = expandEscapes(text);
    return okRaw(noNewline ? text : text + "\n");
  },
};

const findCmd: CommandDef = {
  name: "find",
  description: "Search for files and directories",
  usage: "find [path] [-name pattern] [-type f|d] [-maxdepth n]",
  category: "files",
  execute: (ctx) => {
    const args = ctx.args;
    let base = ".";
    let index = 0;
    if (args[0] && !args[0].startsWith("-")) {
      base = args[0];
      index = 1;
    }
    let name: string | undefined;
    let type: "file" | "dir" | undefined;
    let maxDepth: number | undefined;
    while (index < args.length) {
      const arg = args[index];
      if (arg === "-name") {
        name = args[index + 1];
        index += 2;
      } else if (arg === "-type") {
        const value = args[index + 1];
        if (value !== "f" && value !== "d")
          return fail("find: -type expects f or d");
        type = value === "f" ? "file" : "dir";
        index += 2;
      } else if (arg === "-maxdepth") {
        const value = Number(args[index + 1]);
        if (!Number.isFinite(value) || value < 0)
          return fail("find: -maxdepth expects a non-negative number");
        maxDepth = Math.floor(value);
        index += 2;
      } else {
        return fail(`find: unknown predicate: ${arg}`);
      }
    }
    const abs = ctx.fs.resolve(ctx.state.cwd, base);
    if (!ctx.fs.exists(abs))
      return fail(`find: ${base}: No such file or directory`);
    const matches = ctx.fs.find(abs, { name, type, maxDepth });
    const absoluteStyle = base.startsWith("/") || base.startsWith("~");
    const lines = [abs, ...matches].map((match) => {
      if (absoluteStyle) return ctx.fs.resolve(ctx.state.cwd, match);
      const rel = match.slice(abs.length).replace(/^\//, "");
      if (!rel) return base;
      return base === "." ? `./${rel}` : `${base}/${rel}`;
    });
    return ok(lines.join("\n"));
  },
};

const treeCmd: CommandDef = {
  name: "tree",
  description: "Display a directory tree",
  usage: "tree [-a] [-L depth] [path]",
  category: "files",
  execute: (ctx) => {
    let all = false;
    let depth = 3;
    let base = ".";
    for (let i = 0; i < ctx.args.length; i++) {
      const arg = ctx.args[i]!;
      if (arg === "-a") all = true;
      else if (arg === "-L") {
        const value = Number(ctx.args[++i]);
        if (!Number.isFinite(value) || value < 1)
          return fail("tree: invalid depth");
        depth = Math.min(8, Math.floor(value));
      } else if (!arg.startsWith("-")) base = arg;
      else return fail(`tree: invalid option: ${arg}`);
    }
    const abs = ctx.fs.resolve(ctx.state.cwd, base);
    if (!ctx.fs.isDir(abs)) return fail(`tree: ${base}: No such directory`);
    const lines = [base];
    let dirs = 0;
    let files = 0;
    let truncated = false;
    const walk = (dirAbs: string, prefix: string, level: number) => {
      if (level > depth || lines.length > 500) {
        truncated = lines.length > 500;
        return;
      }
      const entries = ctx.fs.listDir(dirAbs, all);
      entries.forEach((entry, idx) => {
        const last = idx === entries.length - 1;
        if (lines.length >= 500) {
          truncated = true;
          return;
        }
        lines.push(
          `${prefix}${last ? "└── " : "├── "}${entry.name}${entry.type === "dir" ? "/" : ""}`,
        );
        if (entry.type === "dir") {
          dirs++;
          if (level < depth)
            walk(
              joinPath(dirAbs, entry.name),
              prefix + (last ? "    " : "│   "),
              level + 1,
            );
        } else files++;
      });
    };
    walk(abs, "", 1);
    lines.push(
      "",
      `${dirs} directories, ${files} files${truncated ? " (truncated)" : ""}`,
    );
    return ok(lines.join("\n"));
  },
};

const statCmd: CommandDef = {
  name: "stat",
  description: "Display file metadata",
  usage: "stat path ...",
  category: "files",
  execute: (ctx) => {
    if (!ctx.args.length) return fail("usage: stat path ...");
    const errors: string[] = [];
    const lines: string[] = [];
    for (const arg of ctx.args) {
      const abs = ctx.fs.resolve(ctx.state.cwd, arg);
      const info = ctx.fs.stat(abs);
      if (!info) {
        errors.push(`stat: ${arg}: No such file or directory`);
        continue;
      }
      lines.push(
        `  File: ${info.path}`,
        `  Size: ${info.size}  Type: ${info.type === "dir" ? "directory" : "regular file"}  Mode: ${info.mode}`,
      );
    }
    return {
      stdout: lines.length ? lines.join("\n") + "\n" : "",
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code: errors.length ? 1 : 0,
    };
  },
};

const fileCmd: CommandDef = {
  name: "file",
  description: "Identify file types",
  usage: "file path ...",
  category: "files",
  execute: (ctx) => {
    if (!ctx.args.length) return fail("usage: file path ...");
    const errors: string[] = [];
    const lines: string[] = [];
    for (const arg of ctx.args) {
      const abs = ctx.fs.resolve(ctx.state.cwd, arg);
      const node = ctx.fs.get(abs);
      if (!node) {
        errors.push(`file: ${arg}: No such file or directory`);
        continue;
      }
      if (node.type === "dir") lines.push(`${arg}: directory`);
      else if (!node.content) lines.push(`${arg}: empty`);
      else if (
        arg.endsWith(".md") ||
        arg.endsWith(".txt") ||
        arg.endsWith(".json") ||
        arg.endsWith(".zshrc")
      )
        lines.push(`${arg}: ASCII text`);
      else lines.push(`${arg}: data`);
    }
    return {
      stdout: lines.length ? lines.join("\n") + "\n" : "",
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code: errors.length ? 1 : 0,
    };
  },
};

const duCmd: CommandDef = {
  name: "du",
  description: "Estimate file space usage",
  usage: "du [-h] [path ...]",
  category: "files",
  execute: (ctx) => {
    const parsed = parseFlags(ctx.args, "h");
    const paths = parsed.rest.length ? parsed.rest : ["."];
    const human = parsed.flags.has("h");
    const lines: string[] = [];
    const errors: string[] = [];
    for (const arg of paths) {
      const abs = ctx.fs.resolve(ctx.state.cwd, arg);
      if (!ctx.fs.exists(abs)) {
        errors.push(`du: ${arg}: No such file or directory`);
        continue;
      }
      const size = ctx.fs.fileSize(abs);
      lines.push(
        `${human ? humanSize(size) : Math.ceil(size / 1024) + "K"}\t${arg}`,
      );
    }
    return {
      stdout: lines.length ? lines.join("\n") + "\n" : "",
      stderr: errors.length ? errors.join("\n") + "\n" : "",
      code: errors.length ? 1 : 0,
    };
  },
};

const basenameCmd: CommandDef = {
  name: "basename",
  description: "Strip directory and optional suffix from a path",
  usage: "basename path [suffix]",
  category: "files",
  execute: ({ args }) => {
    if (!args[0]) return fail("usage: basename path [suffix]");
    let name = basename(args[0].replace(/\/+$/, "") || "/");
    if (args[1] && name.endsWith(args[1]))
      name = name.slice(0, name.length - args[1].length);
    return ok(name);
  },
};

const dirnameCmd: CommandDef = {
  name: "dirname",
  description: "Strip the last path component",
  usage: "dirname path",
  category: "files",
  execute: ({ args }) => {
    if (!args[0]) return fail("usage: dirname path");
    return ok(dirname(args[0]));
  },
};

const openCmd: CommandDef = {
  name: "open",
  description: "Open a portfolio page, URL, or virtual file",
  usage: "open [page|url|file]",
  category: "navigation",
  execute: (ctx) => {
    const target = ctx.args[0];
    if (!target) return fail("usage: open [page|url|file]");
    if (/^(https?:\/\/|mailto:)/i.test(target)) {
      ctx.io.openUrl(target);
      return ok(`Opening ${target}...`);
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(target))
      return fail(`open: unsupported URL scheme: ${target}`);
    if (
      target.startsWith("/") &&
      !ctx.fs.exists(ctx.fs.resolve(ctx.state.cwd, target))
    ) {
      ctx.io.navigate(target);
      return ok(`Navigating to ${target}...`);
    }
    const external = EXTERNAL_TARGETS[target.toLowerCase()];
    if (external) {
      ctx.io.openUrl(external);
      return ok(`Opening ${external}...`);
    }
    const route = SITE_ROUTES[target.toLowerCase()];
    if (route) {
      ctx.io.navigate(route);
      return ok(`Navigating to ${route}...`);
    }
    const abs = ctx.fs.resolve(ctx.state.cwd, target);
    const node = ctx.fs.get(abs);
    if (node?.type === "file") {
      const read = authRead(ctx, abs, target);
      if (read.error) return fail(`open: ${read.error}`);
      return okRaw(read.content ?? "");
    }
    if (node?.type === "dir")
      return fail(`open: ${target} is a virtual directory; try cd ${target}`);
    return fail(`open: ${target}: No such file or directory`);
  },
};

export const fsCommands: CommandDef[] = [
  pwdCmd,
  cdCmd,
  lsCmd,
  catCmd,
  touchCmd,
  mkdirCmd,
  rmCmd,
  cpCmd,
  mvCmd,
  echoCmd,
  findCmd,
  treeCmd,
  statCmd,
  fileCmd,
  duCmd,
  basenameCmd,
  dirnameCmd,
  openCmd,
];
