import { directoryMap } from "@/lib/constants";
import { COMMAND_MAP, ROOT_PASSWORD, getCommandNames } from "./commands";
import { VirtualFS } from "./fs";
import {
  expandWord,
  parseShellLine,
  type ParsedCommand,
  type ParsedPipeline,
  type ParsedWord,
  type Redirect,
} from "./parser";
import { createSeed } from "./seed";
import type {
  CommandIO,
  CommandResult,
  CompletionResult,
  ExecOutcome,
  OutputLine,
  ShellContext,
  ShellState,
} from "./types";

export interface PromptInfo {
  user: string;
  host: string;
  cwd: string;
  root: boolean;
  home: string;
}

interface StageResult extends CommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

interface PipelineResult {
  stdout: string;
  stderr: string;
  code: number;
  clear?: boolean;
  exit?: boolean;
  requestPassword?: { command: string };
}

const PATH_COMMANDS = new Set([
  "cd",
  "ls",
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "find",
  "tree",
  "touch",
  "mkdir",
  "rm",
  "cp",
  "mv",
  "stat",
  "file",
  "du",
  "open",
  "source",
  ".",
  "tee",
  "base64",
  "less",
  "more",
  "basename",
  "dirname",
  "sort",
  "uniq",
  "cut",
]);

const FLAG_COMPLETIONS: Record<string, string[]> = {
  ls: ["-a", "-l", "-la", "-al", "-h", "-d", "-r", "-1"],
  head: ["-n"],
  tail: ["-n"],
  wc: ["-l", "-w", "-c"],
  grep: ["-i", "-n", "-v", "-c", "-l", "-F", "-h"],
  sort: ["-r", "-n", "-u", "-f"],
  uniq: ["-c", "-d", "-u"],
  cut: ["-d", "-f"],
  rm: ["-r", "-f", "-rf"],
  cp: ["-r"],
  mkdir: ["-p"],
  tree: ["-a", "-L"],
  base64: ["-d"],
  tee: ["-a"],
  theme: ["light", "dark", "system"],
  todo: ["ls", "add", "done", "rm", "clear"],
  git: ["status", "log", "branch", "remote", "--version"],
  uname: ["-a", "-s", "-n", "-r", "-m"],
  sudo: ["-i", "-s"],
};

const OPEN_TARGETS = [
  ...new Set([
    ...Object.keys(directoryMap),
    "music",
    "uses",
    "now",
    "projects",
    "experience",
    "github",
    "linkedin",
  ]),
];

function addOutLine(
  lines: OutputLine[],
  text: string,
  stream: OutputLine["stream"],
) {
  if (!text) return;
  const normalized = text.replace(/\r\n/g, "\n");
  const parts = normalized.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  for (const part of parts) lines.push({ text: part, stream });
}

export class VirtualShell {
  readonly state: ShellState;
  readonly fs: VirtualFS;
  private pendingAuth: { command: string } | null = null;

  constructor(private io: CommandIO) {
    const seed = createSeed();
    this.fs = new VirtualFS(seed.root, seed.home);
    this.state = {
      root: seed.root,
      cwd: seed.home,
      previousCwd: seed.home,
      home: seed.home,
      username: "adarsh",
      hostname: "adarsh-macbook",
      env: { ...seed.env },
      aliases: { ...seed.aliases },
      isRoot: false,
      lastExitCode: 0,
      startedAt: Date.now(),
    };
  }

  getPrompt(): PromptInfo {
    return {
      user: this.state.isRoot ? "root" : this.state.username,
      host: this.state.hostname,
      cwd: this.fs.displayPath(this.state.cwd),
      root: this.state.isRoot,
      home: this.state.home,
    };
  }

  hasPendingAuth() {
    return this.pendingAuth !== null;
  }

  cancelPassword() {
    this.pendingAuth = null;
  }

  async execute(line: string): Promise<ExecOutcome> {
    return this.executeInternal(line);
  }

  async submitPassword(password: string): Promise<ExecOutcome> {
    const pending = this.pendingAuth;
    this.pendingAuth = null;
    if (!pending) {
      return { lines: [], code: 1, cwd: this.state.cwd };
    }
    if (password !== ROOT_PASSWORD) {
      this.state.lastExitCode = 1;
      return {
        lines: [
          { text: "sudo: 1 incorrect password attempt", stream: "stderr" },
        ],
        code: 1,
        cwd: this.state.cwd,
      };
    }
    this.state.isRoot = true;
    const lines: OutputLine[] = [
      { text: "\x1b[32m[sudo] password accepted\x1b[0m", stream: "stdout" },
    ];
    if (!pending.command) {
      lines.push({
        text: "Root privileges escalated for this session.",
        stream: "stdout",
      });
      this.state.env.USER = "root";
      return { lines, code: 0, cwd: this.state.cwd };
    }
    const inner = await this.executeInternal(pending.command);
    lines.push(...inner.lines);
    return {
      lines,
      code: inner.code,
      cwd: inner.cwd,
      clear: inner.clear,
      exit: inner.exit,
      requestPassword: inner.requestPassword,
    };
  }

  private async executeInternal(line: string): Promise<ExecOutcome> {
    const parsed = parseShellLine(line);
    if (parsed.error) {
      this.state.lastExitCode = 2;
      return {
        lines: [{ text: `zsh: ${parsed.error}`, stream: "stderr" }],
        code: 2,
        cwd: this.state.cwd,
      };
    }
    const allLines: OutputLine[] = [];
    let clear = false;
    let exit = false;
    let code = this.state.lastExitCode;
    let ran = false;

    for (const pipeline of parsed.pipelines) {
      if (ran) {
        if (pipeline.control === "&&" && code !== 0) continue;
        if (pipeline.control === "||" && code === 0) continue;
      }
      ran = true;
      const result = await this.runPipeline(pipeline);
      if (result.clear) {
        clear = true;
        allLines.length = 0;
      }
      addOutLine(allLines, result.stdout, "stdout");
      addOutLine(allLines, result.stderr, "stderr");
      code = result.code;
      this.state.lastExitCode = code;
      if (result.requestPassword) {
        this.pendingAuth = result.requestPassword;
        return {
          lines: allLines,
          code,
          cwd: this.state.cwd,
          clear,
          requestPassword: result.requestPassword,
        };
      }
      if (result.exit) {
        exit = true;
        break;
      }
    }
    return {
      lines: allLines,
      code,
      cwd: this.state.cwd,
      clear,
      exit,
    };
  }

  private async runNested(line: string): Promise<CommandResult> {
    const outcome = await this.executeInternal(line);
    const stdout = outcome.lines
      .filter((l) => l.stream === "stdout")
      .map((l) => l.text)
      .join("\n");
    const stderr = outcome.lines
      .filter((l) => l.stream === "stderr")
      .map((l) => l.text)
      .join("\n");
    return {
      stdout: stdout ? stdout + "\n" : "",
      stderr: stderr ? stderr + "\n" : "",
      code: outcome.code,
      clear: outcome.clear,
      exit: outcome.exit,
      requestPassword: outcome.requestPassword,
    };
  }

  private async runPipeline(pipeline: ParsedPipeline): Promise<PipelineResult> {
    let stdin = "";
    let stderr = "";
    let stdout = "";
    let code = 0;
    let clear: boolean | undefined;
    let exit: boolean | undefined;

    for (const stage of pipeline.stages) {
      const result = await this.runStage(stage, stdin);
      if (result.requestPassword) {
        return {
          stdout: "",
          stderr,
          code: result.code,
          requestPassword: result.requestPassword,
        };
      }
      stderr += result.stderr;
      stdout = result.stdout;
      stdin = result.stdout;
      code = result.code;
      if (result.clear) clear = true;
      if (result.exit) {
        exit = true;
        break;
      }
    }
    return { stdout, stderr, code, clear, exit };
  }

  private expandWords(words: ParsedWord[], allowGlob = true): string[] {
    const result: string[] = [];
    const ctx = {
      env: this.state.env,
      home: this.state.home,
      lastExitCode: this.state.lastExitCode,
    };
    for (const word of words) {
      const expanded = expandWord(word, ctx);
      if (allowGlob && word.globbable) {
        const matches = this.fs.glob(expanded, this.state.cwd);
        if (matches.length) {
          result.push(...matches);
          continue;
        }
      }
      if (
        expanded === "" &&
        !word.raw.includes("'") &&
        !word.raw.includes('"')
      ) {
        continue;
      }
      result.push(expanded);
    }
    return result;
  }

  private async runStage(
    stage: ParsedCommand,
    inheritedStdin: string,
  ): Promise<StageResult> {
    const redirects = stage.redirects;
    const inputRedir = [...redirects].reverse().find((r) => r.op === "<");
    let stdin = inheritedStdin;
    if (inputRedir?.target) {
      const target = this.expandWords([inputRedir.target])[0] ?? "";
      const abs = this.fs.resolve(this.state.cwd, target);
      const read = this.readStageFile(abs, target);
      if (read.error) {
        return { stdout: "", stderr: `${target}: ${read.error}\n`, code: 1 };
      }
      stdin = read.content ?? "";
    }

    // Keep arithmetic operators literal for the calculator (`calc 2 * 3`).
    const first = stage.words[0];
    const firstWord = first
      ? expandWord(first, {
          env: this.state.env,
          home: this.state.home,
          lastExitCode: this.state.lastExitCode,
        })
      : "";
    let argv = this.expandWords(
      stage.words,
      !["calc", "bc"].includes(firstWord),
    );
    const tempEnv: Record<string, string | undefined> = {};
    while (argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0]!)) {
      const assignment = argv.shift()!;
      const eq = assignment.indexOf("=");
      const name = assignment.slice(0, eq);
      const value = assignment.slice(eq + 1);
      tempEnv[name] = this.state.env[name];
      this.state.env[name] = value;
    }
    const bareAssignments =
      argv.length === 0 && Object.keys(tempEnv).length > 0;

    // Alias expansion (simple aliases only; loop-protected).
    const seenAliases = new Set<string>();
    let aliasDepth = 0;
    while (argv.length && this.state.aliases[argv[0]!] && aliasDepth < 8) {
      const name = argv[0]!;
      if (seenAliases.has(name)) break;
      seenAliases.add(name);
      const aliasValue = this.state.aliases[name]!;
      const aliasParsed = parseShellLine(aliasValue);
      if (aliasParsed.error || aliasParsed.pipelines.length !== 1) break;
      const aliasPipeline = aliasParsed.pipelines[0]!;
      if (aliasPipeline.stages.length !== 1) break;
      const aliasStage = aliasPipeline.stages[0]!;
      const aliasWords = this.expandWords(aliasStage.words);
      argv = [...aliasWords, ...argv.slice(1)];
      aliasDepth++;
    }

    let result: CommandResult = { stdout: "", stderr: "", code: 0 };
    let commandName = "";
    if (argv.length === 0) {
      result = { stdout: "", stderr: "", code: 0 };
    } else {
      commandName = argv[0]!;
      const command = COMMAND_MAP.get(commandName);
      if (!command) {
        if (commandName.includes("/")) {
          const abs = this.fs.resolve(this.state.cwd, commandName);
          if (this.fs.isFile(abs)) {
            const content = this.fs.readFile(abs) ?? "";
            result = {
              stderr: `zsh: permission denied: ${commandName}\n`,
              code: 126,
            };
          } else {
            result = {
              stderr: `zsh: no such file or directory: ${commandName}\n`,
              code: 127,
            };
          }
        } else {
          result = {
            stderr: `zsh: command not found: ${commandName}\n`,
            code: 127,
          };
        }
      } else {
        const ctx: ShellContext = {
          state: this.state,
          fs: this.fs,
          args: argv.slice(1),
          stdin,
          io: this.io,
          run: (commandLine) => this.runNested(commandLine),
        };
        try {
          result = (await command.execute(ctx)) ?? {};
        } catch (error) {
          result = {
            stderr: `${commandName}: ${error instanceof Error ? error.message : "execution failed"}\n`,
            code: 1,
          };
        }
      }
    }

    if (!bareAssignments) {
      for (const [name, oldValue] of Object.entries(tempEnv)) {
        if (oldValue === undefined) delete this.state.env[name];
        else this.state.env[name] = oldValue;
      }
    }

    let stdout = result.stdout ?? "";
    let stderr = result.stderr ?? "";
    let code = result.code ?? 0;

    const dup = redirects.some((r) => r.dupStdout);
    if (dup && stderr) {
      stdout += stderr;
      stderr = "";
    }
    const outRedir = [...redirects]
      .reverse()
      .find((r) => r.fd === 1 && r.op !== "<" && !r.dupStdout);
    const errRedir = [...redirects]
      .reverse()
      .find((r) => r.fd === 2 && !r.dupStdout);
    if (outRedir?.target) {
      const target = this.expandWords([outRedir.target])[0] ?? "";
      const write = this.writeRedirect(outRedir, target, stdout);
      if (write) {
        stderr += write;
        code = 1;
      } else stdout = "";
    }
    if (errRedir?.target) {
      const target = this.expandWords([errRedir.target])[0] ?? "";
      const write = this.writeRedirect(errRedir, target, stderr);
      if (write) stderr = write;
      else stderr = "";
    }
    return {
      stdout,
      stderr,
      code,
      clear: result.clear,
      exit: result.exit,
      requestPassword: result.requestPassword,
    };
  }

  private readStageFile(
    abs: string,
    display: string,
  ): { content?: string; error?: string } {
    if (
      this.fs.listDir(this.fs.home).some((e) => e.name === ".root_flag") &&
      abs === `${this.state.home}/.root_flag` &&
      !this.state.isRoot
    ) {
      return { error: "Permission denied" };
    }
    const node = this.fs.get(abs);
    if (!node) return { error: "No such file or directory" };
    if (node.type === "dir") return { error: "Is a directory" };
    return { content: node.content };
  }

  private writeRedirect(
    redirect: Redirect,
    target: string,
    content: string,
  ): string | null {
    if (redirect.op === "<") return null;
    if (!target) return "zsh: ambiguous redirect\n";
    const abs = this.fs.resolve(this.state.cwd, target);
    const res = this.fs.writeFile(abs, content, redirect.op === ">>");
    if (!res.ok) return `zsh: ${target}: ${res.error}\n`;
    return null;
  }

  getCompletions(input: string, cursor = input.length): CompletionResult {
    let start = cursor;
    while (start > 0 && !/[\s|&;<>]/.test(input[start - 1]!)) start--;
    const prefix = input.slice(start, cursor);
    const before = input.slice(0, start).trim();
    const previousWords = before ? before.split(/\s+/).filter(Boolean) : [];
    // ignore leading assignments when finding the command
    let cmdIndex = 0;
    while (
      cmdIndex < previousWords.length &&
      /^[A-Za-z_][A-Za-z0-9_]*=/.test(previousWords[cmdIndex]!)
    )
      cmdIndex++;
    const commandName = previousWords[cmdIndex];

    const finish = (candidates: string[]): CompletionResult => {
      const unique = [...new Set(candidates)].sort((a, b) =>
        a.localeCompare(b),
      );
      let commonPrefix = unique[0] ?? "";
      for (const candidate of unique.slice(1)) {
        let i = 0;
        while (
          i < commonPrefix.length &&
          i < candidate.length &&
          commonPrefix[i] === candidate[i]
        )
          i++;
        commonPrefix = commonPrefix.slice(0, i);
      }
      return {
        start,
        end: cursor,
        prefix,
        candidates: unique,
        commonPrefix: unique.length === 1 ? unique[0]! : commonPrefix,
      };
    };

    if (prefix.startsWith("$")) {
      const namePrefix = prefix.slice(1).replace(/^\{/, "");
      return finish(
        Object.keys(this.state.env)
          .filter((name) => name.startsWith(namePrefix))
          .map((name) => `$${name}`),
      );
    }

    if (!commandName) {
      return finish(
        [...getCommandNames(), ...Object.keys(this.state.aliases)].filter(
          (name) => name.startsWith(prefix),
        ),
      );
    }

    if (prefix.startsWith("-") && FLAG_COMPLETIONS[commandName]) {
      return finish(
        FLAG_COMPLETIONS[commandName]!.filter((flag) =>
          flag.startsWith(prefix),
        ),
      );
    }

    if (
      commandName === "help" ||
      commandName === "man" ||
      commandName === "which" ||
      commandName === "type"
    ) {
      return finish(
        [...getCommandNames(), ...Object.keys(this.state.aliases)].filter(
          (name) => name.startsWith(prefix),
        ),
      );
    }
    if (
      commandName === "theme" ||
      commandName === "todo" ||
      commandName === "git"
    ) {
      return finish(
        (FLAG_COMPLETIONS[commandName] ?? []).filter((item) =>
          item.startsWith(prefix),
        ),
      );
    }
    if (commandName === "open") {
      return finish(OPEN_TARGETS.filter((target) => target.startsWith(prefix)));
    }
    if (commandName === "sudo") {
      return finish(
        [...getCommandNames(), ...Object.keys(this.state.aliases)].filter(
          (name) => name.startsWith(prefix),
        ),
      );
    }

    if (
      PATH_COMMANDS.has(commandName) ||
      prefix.includes("/") ||
      prefix.startsWith("~")
    ) {
      return finish(this.pathCompletions(prefix, commandName === "cd"));
    }

    return finish([]);
  }

  private pathCompletions(prefix: string, dirsOnly: boolean): string[] {
    const lastSlash = prefix.lastIndexOf("/");
    let dirPart = "";
    let namePrefix = prefix;
    if (lastSlash >= 0) {
      dirPart = prefix.slice(0, lastSlash + 1);
      namePrefix = prefix.slice(lastSlash + 1);
    }
    let baseDir: string;
    if (!dirPart) baseDir = this.state.cwd;
    else if (dirPart === "/") baseDir = "/";
    else baseDir = this.fs.resolve(this.state.cwd, dirPart.replace(/\/$/, ""));
    if (!this.fs.isDir(baseDir)) return [];
    const includeHidden = namePrefix.startsWith(".");
    const entries = this.fs.listDir(baseDir, includeHidden).filter((entry) => {
      if (dirsOnly && entry.type !== "dir") return false;
      return entry.name.startsWith(namePrefix);
    });
    return entries.map(
      (entry) => `${dirPart}${entry.name}${entry.type === "dir" ? "/" : ""}`,
    );
  }
}

export function applyCompletion(
  input: string,
  cursor: number,
  result: CompletionResult,
): { input: string; cursor: number; list: string[]; applied: boolean } {
  const replace = (value: string, addSpace: boolean) => {
    const suffix = addSpace && !value.endsWith("/") ? " " : "";
    const next =
      input.slice(0, result.start) + value + suffix + input.slice(cursor);
    return {
      input: next,
      cursor: result.start + value.length + suffix.length,
      list: [] as string[],
      applied: true,
    };
  };
  if (result.candidates.length === 0)
    return { input, cursor, list: [], applied: false };
  if (result.candidates.length === 1)
    return replace(result.candidates[0]!, true);
  if (result.commonPrefix.length > result.prefix.length)
    return replace(result.commonPrefix, false);
  return {
    input,
    cursor,
    list: result.candidates,
    applied: false,
  };
}
