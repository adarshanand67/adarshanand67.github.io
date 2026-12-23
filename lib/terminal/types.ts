export interface FileNode {
  type: "file";
  content: string;
}

export interface DirNode {
  type: "dir";
  children: Record<string, FSNode>;
}

export type FSNode = FileNode | DirNode;

export interface TodoItemLike {
  id: string;
  text: string;
  completed: boolean;
}

export interface CommandIO {
  setTheme(theme: "light" | "dark" | "system"): void;
  navigate(path: string): void;
  openUrl(url: string): void;
  clear(): void;
  exit(): void;
  getHistory(): string[];
  addHistory(command: string): void;
  clearHistory(): void;
  getTodos(): TodoItemLike[];
  addTodo(text: string): void;
  toggleTodo(id: string): void;
  removeTodo(id: string): void;
  clearTodos(): void;
  getTheme?: () => string | undefined;
  columns?: number;
}

export interface ShellState {
  root: DirNode;
  cwd: string;
  previousCwd: string;
  home: string;
  username: string;
  hostname: string;
  env: Record<string, string>;
  aliases: Record<string, string>;
  isRoot: boolean;
  lastExitCode: number;
  startedAt: number;
}

export interface CommandResult {
  stdout?: string;
  stderr?: string;
  code?: number;
  clear?: boolean;
  exit?: boolean;
  requestPassword?: { command: string };
}

export interface OutputLine {
  text: string;
  stream: "stdout" | "stderr";
}

export interface ExecOutcome {
  lines: OutputLine[];
  code: number;
  cwd: string;
  clear?: boolean;
  exit?: boolean;
  requestPassword?: { command: string };
}

export interface CompletionResult {
  start: number;
  end: number;
  prefix: string;
  candidates: string[];
  commonPrefix: string;
}

export interface ShellContext {
  state: ShellState;
  fs: import("./fs").VirtualFS;
  args: string[];
  stdin: string;
  io: CommandIO;
  run: (commandLine: string) => Promise<CommandResult>;
}

export interface CommandDef {
  name: string;
  description: string;
  usage?: string;
  aliases?: string[];
  category:
    "navigation" | "files" | "text" | "profile" | "system" | "fun" | "settings";
  hidden?: boolean;
  execute: (ctx: ShellContext) => CommandResult | Promise<CommandResult>;
}
