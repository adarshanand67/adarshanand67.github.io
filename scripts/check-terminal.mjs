import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "terminal-check-"));
const tsc = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tsc.cmd" : "tsc",
);

try {
  execFileSync(
    tsc,
    [
      "lib/terminal/fs.ts",
      "lib/terminal/parser.ts",
      "lib/terminal/ansi.ts",
      "lib/terminal/command-utils.ts",
      "--outDir",
      tmp,
      "--module",
      "commonjs",
      "--moduleResolution",
      "node",
      "--target",
      "es2022",
      "--lib",
      "es2022,dom",
      "--skipLibCheck",
      "--esModuleInterop",
    ],
    { stdio: "inherit" },
  );

  const require = createRequire(import.meta.url);
  const { VirtualFS, normalizePath, wildcardToRegex, createFile } = require(
    path.join(tmp, "fs.js"),
  );
  const { parseShellLine, expandWord, parseSimpleWords } = require(
    path.join(tmp, "parser.js"),
  );
  const { parseAnsi, stripAnsi, styleToCss, color256 } = require(
    path.join(tmp, "ansi.js"),
  );
  const { evaluateMath, encodeBase64, decodeBase64 } = require(
    path.join(tmp, "command-utils.js"),
  );

  // Paths and parser
  assert.equal(normalizePath("~", "/home/adarsh"), "/home/adarsh");
  assert.equal(
    normalizePath("~/projects/../about.md", "/home/adarsh"),
    "/home/adarsh/about.md",
  );
  assert.equal(normalizePath("../..", "/home/adarsh/projects"), "/home");
  const parsed = parseShellLine('echo "hello world" | grep -i hello > out.txt');
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.pipelines[0].stages.length, 2);
  assert.equal(parsed.pipelines[0].stages[1].redirects[0].op, ">");
  const ctx = {
    env: { NAME: "adarsh" },
    home: "/home/adarsh",
    lastExitCode: 7,
  };
  const words = parseSimpleWords("echo $NAME ${NAME} $? 'a $NAME'");
  assert.equal(expandWord(words[0], ctx), "echo");
  assert.equal(expandWord(words[1], ctx), "adarsh");
  assert.equal(expandWord(words[2], ctx), "adarsh");
  assert.equal(expandWord(words[3], ctx), "7");
  assert.equal(expandWord(words[4], ctx), "a $NAME");
  assert.equal(
    parseShellLine("cat *.md").pipelines[0].stages[0].words[1].globbable,
    true,
  );
  assert.equal(
    parseShellLine('cat "*.md"').pipelines[0].stages[0].words[1].globbable,
    false,
  );
  assert.ok(parseShellLine('echo "unterminated').error);
  assert.ok(parseShellLine("ls |").error);
  assert.ok(parseShellLine("ls >").error);
  assert.ok(parseShellLine("ls &").error);
  assert.equal(
    parseShellLine("ls && pwd || echo fail; whoami").pipelines.length,
    4,
  );

  // Virtual filesystem
  const rootNode = {
    type: "dir",
    children: {
      home: {
        type: "dir",
        children: {
          adarsh: {
            type: "dir",
            children: {
              "a.md": createFile("alpha\n"),
              "b.txt": createFile("beta\n"),
              ".hidden": createFile("secret"),
              sub: { type: "dir", children: { "c.md": createFile("gamma\n") } },
            },
          },
        },
      },
    },
  };
  const vfs = new VirtualFS(rootNode);
  assert.equal(vfs.readFile("/home/adarsh/a.md"), "alpha\n");
  assert.deepEqual(vfs.glob("*.md", "/home/adarsh"), ["a.md"]);
  assert.deepEqual(vfs.glob(".hidden", "/home/adarsh"), [".hidden"]);
  assert.deepEqual(vfs.find("/home/adarsh", { type: "file", name: "*.md" }), [
    "/home/adarsh/a.md",
    "/home/adarsh/sub/c.md",
  ]);
  assert.equal(vfs.mkdir("/home/adarsh/new", false).ok, true);
  assert.equal(vfs.writeFile("/home/adarsh/new/f.txt", "one").ok, true);
  assert.equal(vfs.writeFile("/home/adarsh/new/f.txt", "two", true).ok, true);
  assert.equal(vfs.readFile("/home/adarsh/new/f.txt"), "onetwo");
  assert.equal(
    vfs.copy("/home/adarsh/new", "/home/adarsh/copy", false).ok,
    false,
  );
  assert.equal(
    vfs.copy("/home/adarsh/new", "/home/adarsh/copy", true).ok,
    true,
  );
  assert.equal(
    vfs.move("/home/adarsh/copy/f.txt", "/home/adarsh/moved.txt").ok,
    true,
  );
  assert.equal(vfs.isFile("/home/adarsh/moved.txt"), true);
  assert.equal(vfs.rm("/home/adarsh", true).ok, false);
  assert.equal(vfs.rm("/home/adarsh/a.md").ok, true);
  assert.equal(vfs.displayPath("/home/adarsh/sub"), "~/sub");
  assert.equal(wildcardToRegex("*.md").test("a.md"), true);

  // ANSI spans (no HTML strings)
  const spans = parseAnsi(
    "\x1b[31mred\x1b[0m plain \x1b[1;32mbold green\x1b[0m",
  );
  assert.equal(spans.length, 3);
  assert.equal(spans[0].style.fg, "var(--ansi-red)");
  assert.equal(spans[2].style.bold, true);
  assert.equal(stripAnsi("\x1b[31mred\x1b[0m"), "red");
  assert.equal(parseAnsi("\x1b[38;5;196mX")[0].style.fg, "rgb(255, 0, 0)");
  assert.equal(parseAnsi("\x1b[38;2;1;2;3mX")[0].style.fg, "rgb(1, 2, 3)");
  assert.equal(
    parseAnsi("<script>alert(1)</script>")[0].text,
    "<script>alert(1)</script>",
  );
  assert.equal(
    styleToCss(parseAnsi("\x1b[7mX")[0].style).color,
    "var(--ansi-bg)",
  );
  assert.equal(color256(232), "rgb(8, 8, 8)");

  // Safe math + base64
  assert.equal(evaluateMath("2 + 3 * 4"), 14);
  assert.equal(evaluateMath("(2 + 3) * 4"), 20);
  assert.equal(evaluateMath("2 ^ 3 ^ 2"), 512);
  assert.throws(() => evaluateMath("process.exit()"));
  assert.throws(() => evaluateMath("1 / 0"));
  assert.equal(decodeBase64(encodeBase64("hello world")), "hello world");

  console.log("Terminal self-check passed.");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
