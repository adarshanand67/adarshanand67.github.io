import type { DirNode, FSNode, FileNode } from "./types";

export interface FsResult {
  ok: boolean;
  error?: string;
}

export interface StatInfo {
  path: string;
  name: string;
  type: "file" | "dir";
  size: number;
  mode: string;
}

export interface DirEntry {
  name: string;
  type: "file" | "dir";
  size: number;
}

export function normalizePath(
  input: string,
  cwd: string,
  home = "/home/adarsh",
) {
  let target = input;
  if (target === "~") target = home;
  else if (target.startsWith("~/")) target = home + target.slice(1);
  if (!target.startsWith("/")) target = `${cwd}/${target}`;

  const out: string[] = [];
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return "/" + out.join("/");
}

export function joinPath(dir: string, name: string) {
  if (dir === "/") return "/" + name;
  return `${dir}/${name}`;
}

export function basename(path: string) {
  if (path === "/") return "/";
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "/";
}

export function dirname(path: string) {
  if (path === "/") return "/";
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return "/" + parts.join("/");
}

export function wildcardToRegex(pattern: string) {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "*") out += ".*";
    else if (ch === "?") out += ".";
    else if (ch === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end === -1) out += "\\[";
      else {
        let body = pattern.slice(i + 1, end);
        if (body.startsWith("!")) body = "^" + body.slice(1);
        out += `[${body.replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(out + "$");
}

const fail = (error: string): FsResult => ({ ok: false, error });

export class VirtualFS {
  readonly home: string;

  constructor(
    public root: DirNode,
    home = "/home/adarsh",
  ) {
    this.home = home;
  }

  resolve(cwd: string, input: string) {
    return normalizePath(input, cwd, this.home);
  }

  get(abs: string): FSNode | null {
    if (!abs.startsWith("/")) return null;
    if (abs === "/") return this.root;
    let node: FSNode = this.root;
    for (const part of abs.split("/").filter(Boolean)) {
      if (node.type !== "dir") return null;
      const next: FSNode | undefined = node.children[part];
      if (!next) return null;
      node = next;
    }
    return node;
  }

  exists(abs: string) {
    return this.get(abs) !== null;
  }

  isDir(abs: string) {
    return this.get(abs)?.type === "dir";
  }

  isFile(abs: string) {
    return this.get(abs)?.type === "file";
  }

  readFile(abs: string): string | null {
    const node = this.get(abs);
    return node?.type === "file" ? node.content : null;
  }

  fileSize(abs: string): number {
    const node = this.get(abs);
    if (!node) return 0;
    if (node.type === "file") return node.content.length;
    return this.listDir(abs, true).reduce(
      (sum, entry) => sum + this.fileSize(joinPath(abs, entry.name)),
      0,
    );
  }

  listDir(abs: string, all = false): DirEntry[] {
    const node = this.get(abs);
    if (node?.type !== "dir") return [];
    return Object.entries(node.children)
      .filter(([name]) => all || !name.startsWith("."))
      .map(([name, child]) => ({
        name,
        type: child.type,
        size: child.type === "file" ? child.content.length : 0,
      }))
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
  }

  writeFile(abs: string, content: string, append = false): FsResult {
    const parent = this.get(dirname(abs));
    if (!parent || parent.type !== "dir")
      return { ok: false, error: "No such file or directory" };
    const name = basename(abs);
    const existing = parent.children[name];
    if (existing?.type === "dir") return { ok: false, error: "Is a directory" };
    if (existing?.type === "file") {
      existing.content = append ? existing.content + content : content;
    } else {
      parent.children[name] = { type: "file", content };
    }
    return { ok: true };
  }

  mkdir(abs: string, recursive = false): FsResult {
    if (this.exists(abs)) {
      if (recursive && this.isDir(abs)) return { ok: true };
      return { ok: false, error: "File exists" };
    }
    const parentPath = dirname(abs);
    const parent = this.get(parentPath);
    if (!parent || parent.type !== "dir") {
      if (!recursive) return { ok: false, error: "No such file or directory" };
      const parentResult = this.mkdir(parentPath, true);
      if (!parentResult.ok) return parentResult;
    }
    const targetParent = this.get(parentPath);
    if (!targetParent || targetParent.type !== "dir")
      return { ok: false, error: "No such file or directory" };
    targetParent.children[basename(abs)] = { type: "dir", children: {} };
    return { ok: true };
  }

  touch(abs: string): FsResult {
    if (this.exists(abs)) {
      return this.isDir(abs) ? { ok: true } : { ok: true };
    }
    return this.writeFile(abs, "");
  }

  rm(abs: string, recursive = false): FsResult {
    if (
      abs === "/" ||
      abs === "/home" ||
      abs === this.home ||
      abs === "/home/adarsh"
    ) {
      return { ok: false, error: "Permission denied" };
    }
    const parentPath = dirname(abs);
    const parent = this.get(parentPath);
    if (!parent || parent.type !== "dir")
      return fail("No such file or directory");
    const name = basename(abs);
    const node = parent.children[name];
    if (!node) return fail("No such file or directory");
    if (node.type === "dir" && !recursive) {
      const hasChildren = Object.keys(node.children).length > 0;
      if (hasChildren) return fail("Directory not empty");
    }
    delete parent.children[name];
    return { ok: true };
  }

  copy(src: string, dst: string, recursive = false): FsResult {
    const source = this.get(src);
    if (!source) return { ok: false, error: "No such file or directory" };
    if (source.type === "dir" && !recursive)
      return { ok: false, error: "Is a directory" };
    let target = dst;
    if (this.isDir(dst)) target = joinPath(dst, basename(src));
    const parent = this.get(dirname(target));
    if (!parent || parent.type !== "dir")
      return { ok: false, error: "No such file or directory" };
    parent.children[basename(target)] = structuredClone(source);
    return { ok: true };
  }

  move(src: string, dst: string): FsResult {
    const source = this.get(src);
    if (!source) return { ok: false, error: "No such file or directory" };
    let target = dst;
    if (this.isDir(dst)) target = joinPath(dst, basename(src));
    if (src === target) return { ok: true };
    const res = this.copy(src, target, true);
    if (!res.ok) return res;
    this.removeNode(src);
    return { ok: true };
  }

  private removeNode(abs: string) {
    const parent = this.get(dirname(abs));
    if (parent?.type === "dir") delete parent.children[basename(abs)];
  }

  stat(abs: string): StatInfo | null {
    const node = this.get(abs);
    if (!node) return null;
    const isDirNode = node.type === "dir";
    return {
      path: abs,
      name: abs === "/" ? "/" : basename(abs),
      type: node.type,
      size: isDirNode ? this.fileSize(abs) : node.content.length,
      mode: isDirNode ? "drwxr-xr-x" : "-rw-r--r--",
    };
  }

  glob(pattern: string, cwd: string): string[] {
    let base = pattern;
    const absolute = base.startsWith("/") || base.startsWith("~");
    if (base === "~") base = this.home;
    else if (base.startsWith("~/")) base = this.home + base.slice(1);
    if (!base.startsWith("/")) base = `${cwd}/${base}`;
    const segments = base.split("/").filter(Boolean);
    const results: string[] = [];

    const walk = (node: FSNode, index: number, current: string) => {
      if (index >= segments.length) {
        if (current) results.push(current);
        return;
      }
      const seg = segments[index]!;
      if (node.type !== "dir") return;
      const hasMagic = /[*?[\]]/.test(seg);
      if (!hasMagic) {
        if (seg === ".") walk(node, index + 1, current || "/");
        else if (seg === "..")
          walk(node, index + 1, current ? dirname(current) : "/");
        else {
          const child = node.children[seg];
          if (child)
            walk(
              child,
              index + 1,
              current === "/" ? `/${seg}` : `${current}/${seg}`,
            );
        }
        return;
      }
      const re = wildcardToRegex(seg);
      const showHidden = seg.startsWith(".");
      for (const [name, child] of Object.entries(node.children)) {
        if (!showHidden && name.startsWith(".")) continue;
        if (!re.test(name)) continue;
        const nextPath = current === "/" ? `/${name}` : `${current}/${name}`;
        walk(child, index + 1, nextPath);
      }
    };

    walk(this.root, 0, "");
    results.sort();
    if (absolute) return results;
    return results.map((abs) =>
      abs === cwd
        ? "."
        : abs.startsWith(cwd + "/")
          ? abs.slice(cwd.length + 1)
          : abs,
    );
  }

  find(
    baseAbs: string,
    options: { name?: string; type?: "file" | "dir"; maxDepth?: number } = {},
  ): string[] {
    const start = this.get(baseAbs);
    if (!start) return [];
    const nameRe = options.name ? wildcardToRegex(options.name) : null;
    const maxDepth = options.maxDepth ?? Infinity;
    const results: string[] = [];
    const visit = (abs: string, node: FSNode, depth: number) => {
      if (depth > maxDepth) return;
      const matchesType = !options.type || node.type === options.type;
      const matchesName = !nameRe || nameRe.test(basename(abs));
      if (abs !== baseAbs && matchesType && matchesName) results.push(abs);
      if (node.type !== "dir" || depth === maxDepth) return;
      for (const [name, child] of Object.entries(node.children))
        visit(joinPath(abs, name), child, depth + 1);
    };
    visit(baseAbs, start, 0);
    return results.sort();
  }

  displayPath(abs: string) {
    if (abs === this.home) return "~";
    if (abs.startsWith(this.home + "/"))
      return "~" + abs.slice(this.home.length);
    return abs;
  }
}

export function createFile(content: string): FileNode {
  return { type: "file", content };
}
