import { siteConfig } from "@/lib/config";
import {
  contactInfo,
  skillCategories,
  systemStats,
  whoamiInfo,
} from "@/lib/constants";
import { profileData } from "@/data/profile";
import { papersData } from "@/data/papers";
import { booksData } from "@/data/books";
import { hobbyData } from "@/data/hobbies";
import { authRead, evaluateMath, fail, ok, okRaw } from "./command-utils";
import { fsCommands } from "./commands-fs";
import { textCommands } from "./commands-text";
import { quoteArg } from "./parser";
import type { CommandDef, CommandResult, ShellContext } from "./types";

export const ROOT_PASSWORD = "ANTIGRAVITY";

const CATEGORY_TITLES: Record<CommandDef["category"], string> = {
  navigation: "Navigation",
  files: "Files",
  text: "Text Processing",
  profile: "Profile",
  system: "System",
  settings: "Settings & Shell",
  fun: "Fun",
};

function showHelp(ctx: ShellContext): CommandResult {
  const target = ctx.args[0]?.toLowerCase();
  if (target) {
    const aliasValue = ctx.state.aliases[target];
    if (aliasValue) return ok(`${target}: aliased to ${aliasValue}`);
    const cmd =
      COMMAND_MAP.get(target) ??
      COMMAND_MAP.get(ctx.state.aliases[target] ?? "");
    if (!cmd) return fail(`help: no help topic for '${target}'`);
    return ok(
      [
        `NAME`,
        `  ${cmd.name} — ${cmd.description}`,
        `USAGE`,
        `  ${cmd.usage ?? cmd.name}`,
        `CATEGORY`,
        `  ${CATEGORY_TITLES[cmd.category]}`,
      ].join("\n"),
    );
  }
  const groups = new Map<string, string[]>();
  for (const cmd of COMMANDS) {
    if (cmd.hidden) continue;
    const list = groups.get(cmd.category) ?? [];
    list.push(cmd.name);
    groups.set(cmd.category, list);
  }
  const sections: string[] = [
    "Virtual shell — zsh-like sandbox over an in-memory filesystem.",
    "",
  ];
  for (const [category, title] of Object.entries(CATEGORY_TITLES)) {
    const names = groups.get(category as CommandDef["category"]);
    if (!names?.length) continue;
    names.sort();
    sections.push(`${title}:`);
    for (const name of names) {
      const cmd = COMMAND_MAP.get(name)!;
      sections.push(`  ${name.padEnd(11)} ${cmd.description}`);
    }
    sections.push("");
  }
  sections.push(
    "Shell syntax: quotes, escapes, $VAR / ${VAR}, globs (* ?), pipes (|),",
    "&&, ||, ;, redirects (>, >>, <, 2>, 2>&1), history (Ctrl+R), Tab completion.",
    "Type `help <command>` for usage. Try `man sudo` too.",
  );
  return ok(sections.join("\n"));
}

function defineGit(): CommandDef {
  return {
    name: "git",
    description: "Inspect the virtual repository status",
    usage: "git <status|log|branch|remote|--version>",
    category: "system",
    execute: ({ args }) => {
      const sub = args[0] ?? "status";
      if (sub === "--version" || sub === "version")
        return ok("git version 2.47.0 (virtual)");
      if (sub === "status")
        return ok(
          [
            "On branch main",
            "Your branch is up to date with 'origin/main'.",
            "",
            "nothing to commit, working tree clean",
          ].join("\n"),
        );
      if (sub === "branch") return ok("* main\n  remotes/origin/main");
      if (sub === "remote" || sub === "remote -v")
        return ok(
          `origin  https://github.com/${siteConfig.author.github}/${siteConfig.author.github}.github.io.git (fetch)\n` +
            `origin  https://github.com/${siteConfig.author.github}/${siteConfig.author.github}.github.io.git (push)`,
        );
      if (sub === "log")
        return ok(
          [
            "commit 7635ce0 (HEAD -> main, origin/main)",
            "Author: Adarsh Anand <" + siteConfig.author.email + ">",
            "Date:   Recent",
            "",
            "    fix(ui): responsive mobile dock, nav links, and accessibility",
          ].join("\n"),
        );
      if (sub === "init" || sub === "clone" || sub === "push")
        return fail(
          "git: network and repository writes are disabled in the virtual shell",
        );
      return fail(`git: '${sub}' is not a supported subcommand here`);
    },
  };
}

async function fetchJson(url: string, timeoutMs = 5000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const commandsList: CommandDef[] = [
  ...fsCommands,
  ...textCommands,
  {
    name: "help",
    description: "List commands or show help for one command",
    usage: "help [command]",
    category: "system",
    execute: showHelp,
  },
  {
    name: "man",
    description: "Display manual page for a command",
    usage: "man [command]",
    category: "system",
    hidden: true,
    execute: showHelp,
  },
  {
    name: "clear",
    description: "Clear the terminal screen",
    usage: "clear",
    category: "system",
    execute: () => ({ clear: true, code: 0 }),
  },
  {
    name: "reset",
    description: "Reset the terminal screen",
    usage: "reset",
    category: "system",
    hidden: true,
    execute: () => ({ clear: true, code: 0 }),
  },
  {
    name: "exit",
    description: "Close the terminal view",
    usage: "exit",
    category: "system",
    execute: () => ({ stdout: "logout\n", exit: true, code: 0 }),
  },
  {
    name: "logout",
    description: "Close the terminal view",
    usage: "logout",
    category: "system",
    hidden: true,
    execute: () => ({ stdout: "logout\n", exit: true, code: 0 }),
  },
  {
    name: "history",
    description: "Show command history",
    usage: "history [-c] [count]",
    category: "settings",
    execute: (ctx) => {
      if (ctx.args[0] === "-c") {
        ctx.io.clearHistory();
        return ok();
      }
      const entries = [...ctx.io.getHistory()].reverse();
      if (!entries.length) return ok("No history yet.");
      const limit = Number(ctx.args[0]);
      const slice =
        Number.isFinite(limit) && limit > 0
          ? entries.slice(-Math.floor(limit))
          : entries;
      const offset = entries.length - slice.length;
      return ok(
        slice
          .map((cmd, i) => `${String(i + 1 + offset).padStart(5)}  ${cmd}`)
          .join("\n"),
      );
    },
  },
  {
    name: "theme",
    description: "Switch the website color theme",
    usage: "theme [light|dark|system]",
    category: "settings",
    execute: (ctx) => {
      const mode = ctx.args[0]?.toLowerCase();
      if (!mode) return ok(`Current theme: ${ctx.io.getTheme?.() ?? "system"}`);
      if (!["light", "dark", "system"].includes(mode))
        return fail(
          `theme: invalid theme '${mode}'. Use light, dark, or system.`,
        );
      ctx.io.setTheme(mode as "light" | "dark" | "system");
      return ok(`Theme set to ${mode}.`);
    },
  },
  {
    name: "todo",
    description: "Manage persisted todo items",
    usage: "todo [ls|add <text>|done <id|n>|rm <id|n>|clear]",
    category: "settings",
    execute: (ctx) => {
      const sub = (ctx.args[0] ?? "ls").toLowerCase();
      const rest = ctx.args.slice(1);
      const todos = ctx.io.getTodos();
      if (sub === "ls" || sub === "list") {
        if (!todos.length)
          return ok("Todo list is empty. Try `todo add buy milk`.");
        return ok(
          todos
            .map(
              (t, i) =>
                `${i + 1}. [${t.completed ? "x" : " "}] ${t.text} (${t.id})`,
            )
            .join("\n"),
        );
      }
      if (sub === "add") {
        const text = rest.join(" ").trim();
        if (!text) return fail("usage: todo add <text>");
        ctx.io.addTodo(text);
        return ok(`Added: ${text}`);
      }
      const resolveId = (token: string | undefined) => {
        if (!token) return undefined;
        if (/^\d+$/.test(token)) return todos[Number(token) - 1]?.id;
        return todos.find((t) => t.id === token)?.id;
      };
      if (sub === "done" || sub === "toggle") {
        const id = resolveId(rest[0]);
        if (!id) return fail(`todo: no item '${rest[0] ?? ""}'`);
        ctx.io.toggleTodo(id);
        return ok(`Toggled item ${rest[0]}`);
      }
      if (sub === "rm" || sub === "remove") {
        const id = resolveId(rest[0]);
        if (!id) return fail(`todo: no item '${rest[0] ?? ""}'`);
        ctx.io.removeTodo(id);
        return ok(`Removed item ${rest[0]}`);
      }
      if (sub === "clear") {
        ctx.io.clearTodos();
        return ok("Cleared all todos.");
      }
      return fail(`todo: unknown subcommand '${sub}'`);
    },
  },
  {
    name: "alias",
    description: "Define or list shell aliases",
    usage: "alias [name='command']",
    category: "settings",
    execute: (ctx) => {
      if (!ctx.args.length) {
        const lines = Object.entries(ctx.state.aliases)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, value]) => `${name}='${value}'`);
        return ok(lines.join("\n") || "No aliases defined.");
      }
      const lines: string[] = [];
      for (const arg of ctx.args) {
        const eq = arg.indexOf("=");
        if (eq === -1) {
          const current = ctx.state.aliases[arg];
          lines.push(
            current ? `${arg}='${current}'` : `alias: ${arg}: not found`,
          );
          continue;
        }
        const name = arg.slice(0, eq);
        const value = arg.slice(eq + 1);
        if (!/^[A-Za-z0-9_.-]+$/.test(name))
          return fail(`alias: invalid name '${name}'`);
        ctx.state.aliases[name] = value;
      }
      return ok(lines.join("\n"));
    },
  },
  {
    name: "unalias",
    description: "Remove shell aliases",
    usage: "unalias [-a] name ...",
    category: "settings",
    execute: (ctx) => {
      if (ctx.args[0] === "-a") {
        ctx.state.aliases = {};
        return ok();
      }
      if (!ctx.args.length) return fail("usage: unalias [-a] name ...");
      const missing = ctx.args.filter((name) => !(name in ctx.state.aliases));
      for (const name of ctx.args) delete ctx.state.aliases[name];
      return missing.length ? fail(`unalias: ${missing[0]}: not found`) : ok();
    },
  },
  {
    name: "export",
    description: "Set or list environment variables",
    usage: "export [NAME=value ...]",
    category: "settings",
    execute: (ctx) => {
      if (!ctx.args.length) {
        return ok(
          Object.entries(ctx.state.env)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}=${v}`)
            .join("\n"),
        );
      }
      for (const arg of ctx.args) {
        const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(arg);
        if (!match) return fail(`export: '${arg}': not a valid identifier`);
        ctx.state.env[match[1]!] = match[2]!;
        if (match[1] === "HOME") ctx.state.home = match[2]!;
      }
      return ok();
    },
  },
  {
    name: "unset",
    description: "Remove environment variables",
    usage: "unset NAME ...",
    category: "settings",
    execute: (ctx) => {
      for (const name of ctx.args) delete ctx.state.env[name];
      return ok();
    },
  },
  {
    name: "source",
    description: "Execute commands from a virtual file",
    usage: "source file",
    category: "settings",
    execute: async (ctx) => {
      if (!ctx.args[0]) return fail("usage: source file");
      const abs = ctx.fs.resolve(ctx.state.cwd, ctx.args[0]);
      const read = authRead(ctx, abs, ctx.args[0]);
      if (read.error) return fail(`source: ${read.error}`);
      let stdout = "";
      let stderr = "";
      let code = 0;
      for (const line of (read.content ?? "").split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const result = await ctx.run(trimmed);
        stdout += result.stdout ?? "";
        stderr += result.stderr ?? "";
        if (result.code !== undefined) code = result.code;
      }
      return { stdout, stderr, code };
    },
  },
  {
    name: ".",
    description: "Execute commands from a virtual file",
    usage: ". file",
    category: "settings",
    hidden: true,
    execute: async (ctx) => {
      const source = COMMAND_MAP.get("source")!;
      return (await source.execute(ctx)) as CommandResult;
    },
  },
  {
    name: "which",
    description: "Locate a command or alias",
    usage: "which name ...",
    category: "system",
    execute: (ctx) => {
      if (!ctx.args.length) return fail("usage: which name ...");
      const lines: string[] = [];
      let code = 0;
      for (const name of ctx.args) {
        if (ctx.state.aliases[name]) {
          lines.push(`${name}: aliased to ${ctx.state.aliases[name]}`);
        } else if (COMMAND_MAP.has(name)) {
          lines.push(`/usr/bin/${name}`);
        } else {
          lines.push(`${name} not found`);
          code = 1;
        }
      }
      return { stdout: lines.join("\n") + "\n", code };
    },
  },
  {
    name: "type",
    description: "Describe how a name would be interpreted",
    usage: "type name ...",
    category: "system",
    execute: (ctx) => {
      if (!ctx.args.length) return fail("usage: type name ...");
      const lines: string[] = [];
      let code = 0;
      for (const name of ctx.args) {
        if (ctx.state.aliases[name])
          lines.push(`${name} is an alias for ${ctx.state.aliases[name]}`);
        else if (COMMAND_MAP.has(name))
          lines.push(`${name} is /usr/bin/${name}`);
        else {
          lines.push(`${name} not found`);
          code = 1;
        }
      }
      return { stdout: lines.join("\n") + "\n", code };
    },
  },
  {
    name: "env",
    description: "Print the environment",
    usage: "env",
    category: "system",
    execute: ({ state }) =>
      ok(
        Object.entries(state.env)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join("\n"),
      ),
  },
  {
    name: "printenv",
    description: "Print environment variables",
    usage: "printenv [NAME ...]",
    category: "system",
    execute: (ctx) => {
      if (!ctx.args.length) {
        return ok(
          Object.entries(ctx.state.env)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}=${v}`)
            .join("\n"),
        );
      }
      const rows: string[] = [];
      let code = 0;
      for (const name of ctx.args) {
        if (name in ctx.state.env) rows.push(ctx.state.env[name]!);
        else code = 1;
      }
      return { stdout: rows.length ? rows.join("\n") + "\n" : "", code };
    },
  },
  {
    name: "uname",
    description: "Print system information",
    usage: "uname [-a| -s| -n| -r| -m]",
    category: "system",
    execute: ({ args, state }) => {
      const flags = new Set(args.join("").replace(/^-/, "").split(""));
      if (!args.length || flags.has("s")) {
        if (!args.length) return ok("Darwin");
      }
      const values: Record<string, string> = {
        s: "Darwin",
        n: state.hostname,
        r: "24.6.0",
        m: "arm64",
      };
      if (flags.has("a"))
        return ok(
          "Darwin Adarshs-MacBook-Air.local 24.6.0 Darwin Kernel Version 24.6.0 arm64",
        );
      const order = ["s", "n", "r", "m"].filter((f) => flags.has(f));
      if (!order.length) return fail(`uname: invalid option: ${args[0]}`);
      return ok(order.map((f) => values[f]).join(" "));
    },
  },
  {
    name: "hostname",
    description: "Print the host name",
    usage: "hostname",
    category: "system",
    execute: ({ state }) => ok(state.hostname),
  },
  {
    name: "whoami",
    description: "Print the current user name",
    usage: "whoami",
    category: "profile",
    execute: ({ state }) => ok(state.isRoot ? "root" : state.username),
  },
  {
    name: "id",
    description: "Print user and group ids",
    usage: "id",
    category: "system",
    execute: ({ state }) =>
      ok(
        state.isRoot
          ? "uid=0(root) gid=0(wheel) groups=0(wheel)"
          : `uid=501(${state.username}) gid=20(staff) groups=20(staff)`,
      ),
  },
  {
    name: "profile",
    description: "Show profile summary",
    usage: "profile",
    category: "profile",
    execute: () =>
      ok(
        [
          ...whoamiInfo,
          "",
          `Location: ${profileData.location}`,
          `Education: ${profileData.education.degree}, ${profileData.education.university} (${profileData.education.years})`,
          "",
          profileData.bio.short,
        ].join("\n"),
      ),
  },
  {
    name: "date",
    description: "Print the current date and time",
    usage: "date [-u]",
    category: "system",
    execute: ({ args }) =>
      ok(args[0] === "-u" ? new Date().toUTCString() : new Date().toString()),
  },
  {
    name: "uptime",
    description: "Show virtual shell uptime",
    usage: "uptime",
    category: "system",
    execute: ({ state }) => {
      const total = Math.max(
        0,
        Math.floor((Date.now() - state.startedAt) / 1000),
      );
      const hours = Math.floor(total / 3600);
      const mins = Math.floor((total % 3600) / 60);
      const secs = total % 60;
      const formatted =
        hours > 0
          ? `${hours} hr, ${mins} min`
          : mins > 0
            ? `${mins} min, ${secs} sec`
            : `${secs} sec`;
      return ok(`up ${formatted} (virtual session)`);
    },
  },
  {
    name: "resume",
    description: "Print resume markdown",
    usage: "resume",
    category: "profile",
    execute: (ctx) => {
      const read = authRead(ctx, `${ctx.state.home}/resume.md`, "resume.md");
      return read.error ? fail(read.error) : okRaw(read.content ?? "");
    },
  },
  {
    name: "experience",
    description: "Show work experience",
    usage: "experience",
    category: "profile",
    execute: (ctx) => {
      const cmd = COMMAND_MAP.get("resume")!;
      return cmd.execute(ctx) as CommandResult;
    },
  },
  {
    name: "contact",
    description: "Show contact information",
    usage: "contact",
    category: "profile",
    execute: () =>
      ok(
        [
          ...contactInfo,
          `Website: ${siteConfig.url}`,
          "",
          "Use `open github` or `open uses` to navigate the portfolio.",
        ].join("\n"),
      ),
  },
  {
    name: "skills",
    description: "Show technical skills",
    usage: "skills",
    category: "profile",
    execute: () =>
      ok(
        Object.entries(skillCategories)
          .map(([category, skills]) => `${category}:\n  ${skills.join(" | ")}`)
          .join("\n\n"),
      ),
  },
  {
    name: "papers",
    description: "List research papers",
    usage: "papers [query]",
    category: "profile",
    execute: ({ args }) => {
      const query = args.join(" ").toLowerCase();
      const filtered = papersData.filter(
        (p) => !query || p.title.toLowerCase().includes(query),
      );
      if (!filtered.length) return ok("No matching papers.");
      return ok(filtered.map((p) => `- ${p.title}\n  ${p.url}`).join("\n"));
    },
  },
  {
    name: "books",
    description: "List books I have read",
    usage: "books [query]",
    category: "profile",
    execute: ({ args }) => {
      const query = args.join(" ").toLowerCase();
      const filtered = booksData.filter(
        (b) =>
          !query ||
          b.title.toLowerCase().includes(query) ||
          b.author.toLowerCase().includes(query) ||
          (b.tags ?? []).some((t) => t.toLowerCase().includes(query)),
      );
      if (!filtered.length) return ok("No matching books.");
      return ok(
        filtered
          .map((b) => `- ${b.title} — ${b.author}${b.recommended ? " ★" : ""}`)
          .join("\n"),
      );
    },
  },
  {
    name: "anime",
    description: "Show where to browse the anime list",
    usage: "anime",
    category: "profile",
    execute: () =>
      ok(
        "Anime watchlist lives at /anime.\nRun `open anime` to browse it in the site UI.",
      ),
  },
  {
    name: "hobbies",
    description: "List hobbies",
    usage: "hobbies",
    category: "profile",
    execute: () =>
      ok(hobbyData.map((h) => `- ${h.name}: ${h.description}`).join("\n")),
  },
  {
    name: "github",
    description: "Show GitHub profile stats",
    usage: "github",
    category: "profile",
    execute: async () => {
      const user = siteConfig.author.github;
      try {
        const data = await fetchJson(`https://api.github.com/users/${user}`);
        return ok(
          [
            `GitHub: ${data.login}`,
            `Name: ${data.name ?? "N/A"}`,
            `Repos: ${data.public_repos ?? 0}`,
            `Followers: ${data.followers ?? 0}`,
            `Bio: ${data.bio || "N/A"}`,
            `URL: ${data.html_url}`,
          ].join("\n"),
        );
      } catch {
        return fail(
          `github: request failed (offline or rate limited). Visit https://${siteConfig.contact.github}`,
        );
      }
    },
  },
  {
    name: "projects",
    description: "List public GitHub projects",
    usage: "projects",
    category: "profile",
    execute: async (ctx) => {
      const user = siteConfig.author.github;
      try {
        const data = await fetchJson(
          `https://api.github.com/users/${user}/repos?sort=updated&per_page=8&type=public`,
        );
        if (!Array.isArray(data)) throw new Error("bad payload");
        const repos = data.filter((r: any) => !r.fork && r.name !== user);
        if (!repos.length) return ok("No public projects found.");
        return ok(
          repos
            .slice(0, 8)
            .map(
              (r: any) =>
                `${r.name} ★${r.stargazers_count}${r.language ? ` [${r.language}]` : ""}\n  ${r.description ?? "No description"}\n  ${r.html_url}`,
            )
            .join("\n"),
        );
      } catch {
        const local = ctx.fs.readFile(`${ctx.state.home}/projects/README.md`);
        return fail(
          `projects: GitHub request failed. Try \`ls ${ctx.fs.displayPath(ctx.state.home)}/projects\` or visit https://${siteConfig.contact.github}${local ? "" : ""}`,
        );
      }
    },
  },
  {
    name: "neofetch",
    description: "Display system information with ASCII art",
    usage: "neofetch",
    category: "system",
    execute: () => ok(systemStats().join("\n")),
  },
  {
    name: "calc",
    description: "Evaluate a mathematical expression safely",
    usage: "calc <expression>",
    category: "fun",
    execute: (ctx) => {
      const expr = ctx.args.length ? ctx.args.join(" ") : ctx.stdin.trim();
      if (!expr) return fail("usage: calc <expression>");
      try {
        const result = evaluateMath(expr);
        return ok(
          `${expr} = ${Number.isInteger(result) ? result : result.toPrecision(12).replace(/\.?0+$/, "")}`,
        );
      } catch (error) {
        return fail(
          `calc: ${error instanceof Error ? error.message : "invalid expression"}`,
        );
      }
    },
  },
  {
    name: "bc",
    description: "Evaluate a mathematical expression",
    usage: "bc",
    category: "fun",
    hidden: true,
    execute: (ctx) => {
      const calc = COMMAND_MAP.get("calc")!;
      const expr = ctx.stdin.trim() || ctx.args.join(" ");
      return calc.execute({ ...ctx, args: [expr] }) as CommandResult;
    },
  },
  {
    name: "fortune",
    description: "Print a random developer fortune",
    usage: "fortune",
    category: "fun",
    execute: () => {
      const fortunes = [
        "Coffee is the input, code is the output.",
        "A bug you found today will be fixed tomorrow.",
        "The best error message is the one that never happens.",
        "Security is a process, not a product.",
        "Small functions, clear names, fewer surprises.",
        "Make it work, make it right, make it fast.",
      ];
      return ok(fortunes[Math.floor(Math.random() * fortunes.length)]!);
    },
  },
  {
    name: "quote",
    description: "Print a programming quote",
    usage: "quote",
    category: "fun",
    execute: () => {
      const quotes = [
        '"The best way to predict the future is to invent it." — Alan Kay',
        '"Simplicity is prerequisite for reliability." — Edsger W. Dijkstra',
        '"Premature optimization is the root of all evil." — Donald Knuth',
        '"Programs must be written for people to read." — Harold Abelson',
      ];
      return ok(quotes[Math.floor(Math.random() * quotes.length)]!);
    },
  },
  {
    name: "joke",
    description: "Print a programming joke",
    usage: "joke",
    category: "fun",
    execute: () => {
      const jokes = [
        "Why do programmers prefer dark mode? Because light attracts bugs.",
        "There are only 10 kinds of people: those who understand binary and those who don't.",
        "A SQL query walks into a bar, approaches two tables and asks: may I join you?",
        "I would tell you a UDP joke, but you might not get it.",
      ];
      return ok(jokes[Math.floor(Math.random() * jokes.length)]!);
    },
  },
  {
    name: "haiku",
    description: "Generate a tech haiku",
    usage: "haiku",
    category: "fun",
    execute: () => {
      const haikus = [
        [
          "Code flows like a stream,",
          "Bugs hide in the shadows deep,",
          "Logic finds the way.",
        ],
        [
          "Silent terminal,",
          "green cursor waits patiently,",
          "build passes at last.",
        ],
        [
          "Pipes carry the text,",
          "stderr falls beside stdout,",
          "exit code is zero.",
        ],
      ];
      const pick = haikus[Math.floor(Math.random() * haikus.length)]!;
      return ok(["", ...pick, ""].join("\n"));
    },
  },
  {
    name: "sudo",
    description: "Execute a command with escalated privileges",
    usage: "sudo <command> | sudo -i",
    category: "settings",
    execute: async (ctx) => {
      const { args, state } = ctx;
      if (!args.length) return fail("usage: sudo <command>");
      if (args.length === 1 && args[0] === ROOT_PASSWORD) {
        state.isRoot = true;
        return ok(
          "\x1b[32m[ACCESS GRANTED]\x1b[0m\nRoot privileges escalated for this session.\nTry: cat .root_flag",
        );
      }
      if (args[0] === "-k" || args[0] === "-K") {
        state.isRoot = false;
        state.env.USER = state.username;
        return ok("sudo: credentials cleared; root privileges dropped.");
      }
      if (args[0] === "-l") {
        return ok(
          state.isRoot
            ? "User root may run any command without a password."
            : "User adarsh may run any command after authenticating.\nHint: read ~/.ctf_hint.txt if you get stuck.",
        );
      }
      if (args[0] === "-i" || args[0] === "-s") {
        if (state.isRoot) return ok("Already root.");
        return { requestPassword: { command: "" } };
      }
      if (args[0]!.startsWith("-"))
        return fail(`sudo: unknown option: ${args[0]}`);
      if (state.isRoot && !args[0]!.startsWith("-")) {
        const result = await ctx.run(args.map(quoteArg).join(" "));
        return result;
      }
      return {
        requestPassword: {
          command: args.map(quoteArg).join(" "),
        },
      };
    },
  },
  defineGit(),
];

export const COMMANDS: CommandDef[] = commandsList;
export const COMMAND_MAP = new Map<string, CommandDef>(
  commandsList.map((command) => [command.name, command]),
);

export function getCommandNames(): string[] {
  return [...COMMAND_MAP.keys()]
    .filter((name) => !COMMAND_MAP.get(name)?.hidden)
    .sort();
}
