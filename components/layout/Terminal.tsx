"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Copy } from "lucide-react";
import { useStore, type TerminalLine } from "@/lib/store";
import { SectionHeader } from "./SectionHeader";
import { stripAnsi, parseAnsi, styleToCss } from "@/lib/terminal/ansi";
import {
  applyCompletion,
  VirtualShell,
  type PromptInfo,
} from "@/lib/terminal/shell";
import type { CompletionResult, ExecOutcome } from "@/lib/terminal/types";
import { cn } from "@/lib/utils";

let lineCounter = 0;
function makeLine(
  kind: TerminalLine["kind"],
  text: string,
  prompt?: TerminalLine["prompt"],
): TerminalLine {
  lineCounter += 1;
  return { id: `tl-${Date.now()}-${lineCounter}`, kind, text, prompt };
}

function AnsiText({ text }: { text: string }) {
  const spans = useMemo(() => parseAnsi(text), [text]);
  if (!spans.length) return null;
  return (
    <>
      {spans.map((span, idx) => (
        <span key={idx} style={styleToCss(span.style) as React.CSSProperties}>
          {span.text}
        </span>
      ))}
    </>
  );
}

function formatCandidateColumns(candidates: string[], width = 80): string {
  if (!candidates.length) return "";
  const colWidth = Math.min(
    32,
    Math.max(...candidates.map((c) => c.length)) + 2,
  );
  const perRow = Math.max(1, Math.floor(width / colWidth));
  const rows: string[] = [];
  for (let i = 0; i < candidates.length; i += perRow) {
    rows.push(
      candidates
        .slice(i, i + perRow)
        .map((c) => c.padEnd(colWidth))
        .join("")
        .trimEnd(),
    );
  }
  return rows.join("\n");
}

function PromptLabel({
  prompt,
  passwordMode,
}: {
  prompt: PromptInfo;
  passwordMode: boolean;
}) {
  if (passwordMode) {
    return (
      <span className="text-yellow-600 dark:text-yellow-400 shrink-0">
        [sudo] password for {prompt.user}:
      </span>
    );
  }
  return (
    <span className="shrink-0 select-none">
      <span className={prompt.root ? "text-red-500" : "text-green-500"}>
        {prompt.user}@{prompt.host}
      </span>{" "}
      <span className="text-cyan-600 dark:text-cyan-400">{prompt.cwd}</span>{" "}
      <span className={prompt.root ? "text-red-500" : "text-foreground"}>
        {prompt.root ? "#" : "%"}
      </span>
    </span>
  );
}

function TerminalHeader({
  onMouseDown,
  maximized,
  onClose,
  onMinimize,
  onMaximize,
  onResetPosition,
  isRoot,
  onCopy,
  fontSize,
  onFontChange,
}: {
  onMouseDown: (e: React.MouseEvent) => void;
  maximized: boolean;
  onClose: () => void;
  onMinimize: () => void;
  onMaximize: () => void;
  onResetPosition: () => void;
  isRoot: boolean;
  onCopy: () => void;
  fontSize: number;
  onFontChange: (delta: number) => void;
}) {
  return (
    <div
      onMouseDown={onMouseDown}
      onDoubleClick={onResetPosition}
      className="bg-zinc-100/95 dark:bg-zinc-900/95 px-3 sm:px-4 h-9 flex items-center gap-2 border-b border-zinc-200/70 dark:border-white/10 cursor-grab active:cursor-grabbing select-none rounded-t-lg shrink-0"
    >
      <div className="flex gap-2 items-center">
        <button
          type="button"
          aria-label="Close terminal"
          title="Close terminal"
          onClick={onClose}
          onMouseDown={(e) => e.stopPropagation()}
          className="group w-3 h-3 rounded-full bg-[#ff5f56] border border-[#e0443e] hover:brightness-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <span className="opacity-0 group-hover:opacity-70 text-[7px] leading-none text-black/70 font-bold">
            ×
          </span>
        </button>
        <button
          type="button"
          aria-label="Minimize terminal"
          title="Minimize terminal"
          onClick={onMinimize}
          onMouseDown={(e) => e.stopPropagation()}
          className="group w-3 h-3 rounded-full bg-[#ffbd2e] border border-[#dea123] hover:brightness-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500"
        >
          <span className="opacity-0 group-hover:opacity-70 text-[7px] leading-none text-black/70 font-bold">
            −
          </span>
        </button>
        <button
          type="button"
          aria-label={maximized ? "Restore terminal" : "Maximize terminal"}
          title={maximized ? "Restore terminal (Esc)" : "Maximize terminal"}
          onClick={onMaximize}
          onMouseDown={(e) => e.stopPropagation()}
          className="group w-3 h-3 rounded-full bg-[#27c93f] border border-[#1aab29] hover:brightness-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
        >
          <span className="opacity-0 group-hover:opacity-70 text-[7px] leading-none text-black/70 font-bold">
            +
          </span>
        </button>
      </div>
      <div className="flex-1 text-center min-w-0 pr-1">
        <span className="text-zinc-500 dark:text-zinc-400 text-xs font-semibold font-mono opacity-90 flex items-center justify-center gap-1.5 truncate">
          <span aria-hidden="true">▣</span> adarsh — -zsh
          {isRoot && (
            <span className="text-red-500 font-bold" title="Root shell">
              (root)
            </span>
          )}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Decrease terminal font size"
          title="Decrease font size (Cmd/Ctrl -)"
          onClick={() => onFontChange(-1)}
          onMouseDown={(e) => e.stopPropagation()}
          className="hidden sm:flex h-6 w-6 items-center justify-center rounded text-zinc-500 hover:text-foreground hover:bg-zinc-200/70 dark:hover:bg-white/10 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
        >
          A-
        </button>
        <span className="sr-only" aria-live="polite">
          Font size {fontSize}
        </span>
        <button
          type="button"
          aria-label="Increase terminal font size"
          title="Increase font size (Cmd/Ctrl +)"
          onClick={() => onFontChange(1)}
          onMouseDown={(e) => e.stopPropagation()}
          className="hidden sm:flex h-6 w-6 items-center justify-center rounded text-zinc-500 hover:text-foreground hover:bg-zinc-200/70 dark:hover:bg-white/10 text-xs font-mono focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
        >
          A+
        </button>
        <button
          type="button"
          aria-label="Copy terminal output"
          title="Copy terminal output"
          onClick={onCopy}
          onMouseDown={(e) => e.stopPropagation()}
          className="flex h-6 w-6 items-center justify-center rounded text-zinc-500 hover:text-foreground hover:bg-zinc-200/70 dark:hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
        >
          <Copy size={12} />
        </button>
      </div>
    </div>
  );
}

export function Terminal() {
  const router = useRouter();
  const { setTheme, theme, resolvedTheme } = useTheme();
  const {
    lines,
    setLines,
    setHistory,
    history,
    historyIndex,
    setHistoryIndex,
    input,
    setInput,
    passwordMode,
    setPasswordMode,
    isIntroDone,
    isExpanded,
    setIsExpanded,
    setHeroViewMode,
    terminalHeight,
    setTerminalHeight,
    terminalFontSize,
    setTerminalFontSize,
    position,
    setPosition,
    isDragging,
    setIsDragging,
    addToHistory,
  } = useStore();

  const themeRef = useRef(theme);
  themeRef.current = resolvedTheme ?? theme;

  const shellRef = useRef<VirtualShell | null>(null);
  if (!shellRef.current) {
    shellRef.current = new VirtualShell({
      setTheme: (mode) => setTheme(mode),
      navigate: (path) => router.push(path),
      openUrl: (url) => window.open(url, "_blank", "noopener,noreferrer"),
      clear: () => {},
      exit: () => {},
      getHistory: () => useStore.getState().history,
      addHistory: (command) => useStore.getState().addToHistory(command),
      clearHistory: () => useStore.getState().setHistory([]),
      getTodos: () => useStore.getState().todos,
      addTodo: (text) => useStore.getState().addTodo(text),
      toggleTodo: (id) => useStore.getState().toggleTodo(id),
      removeTodo: (id) => useStore.getState().removeTodo(id),
      clearTodos: () => useStore.getState().clearTodos(),
      getTheme: () => themeRef.current,
      columns: 80,
    });
  }
  const shell = shellRef.current;

  const [prompt, setPrompt] = useState<PromptInfo>(() => shell.getPrompt());
  const [maximized, setMaximized] = useState(false);
  const [searchState, setSearchState] = useState<{
    query: string;
    original: string;
  } | null>(null);
  const searchIndexRef = useRef(0);
  const [statusMessage, setStatusMessage] = useState("");
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const wasAtBottomRef = useRef(true);
  const draftInputRef = useRef("");
  const dragStartRef = useRef({ x: 0, y: 0 });
  const initialPosRef = useRef({ x: 0, y: 0 });
  const resizeRef = useRef<{ startY: number; startHeight: number } | null>(
    null,
  );

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const showStatus = useCallback((message: string) => {
    setStatusMessage(message);
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => setStatusMessage(""), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!wasAtBottomRef.current) return;
    const frame = requestAnimationFrame(scrollToBottom);
    return () => cancelAnimationFrame(frame);
  }, [lines, isIntroDone, scrollToBottom]);

  useEffect(() => {
    if (isExpanded && isIntroDone) inputRef.current?.focus();
  }, [isExpanded, isIntroDone]);

  useEffect(() => {
    if (!maximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMaximized(false);
    };
    window.addEventListener("keydown", onKey);
    // prevent background scroll while full-screen terminal is open
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [maximized]);

  const appendOutputLines = useCallback(
    (outcomeLines: Array<{ text: string; stream: "stdout" | "stderr" }>) => {
      if (!outcomeLines.length) return;
      setLines((prev) => [
        ...prev,
        ...outcomeLines.map((line) =>
          makeLine(line.stream === "stderr" ? "stderr" : "output", line.text),
        ),
      ]);
    },
    [setLines],
  );

  const applyOutcome = useCallback(
    async (outcome: ExecOutcome) => {
      setPrompt(shell.getPrompt());
      if (outcome.clear) {
        setLines(
          outcome.lines.map((line) =>
            makeLine(line.stream === "stderr" ? "stderr" : "output", line.text),
          ),
        );
      } else {
        appendOutputLines(outcome.lines);
      }
      if (outcome.requestPassword) {
        setPasswordMode(true);
      } else {
        setPasswordMode(false);
      }
      if (outcome.exit) {
        setTimeout(() => setHeroViewMode("profile"), 350);
      }
    },
    [appendOutputLines, setHeroViewMode, setLines, setPasswordMode, shell],
  );

  const submitLine = useCallback(
    async (value: string) => {
      if (passwordMode) {
        setInput("");
        wasAtBottomRef.current = true;
        setPasswordMode(false);
        const outcome = await shell.submitPassword(value);
        await applyOutcome(outcome);
        return;
      }
      const trimmed = value.trim();
      if (!trimmed) {
        setInput("");
        return;
      }
      const currentPrompt = shell.getPrompt();
      wasAtBottomRef.current = true;
      setLines((prev) => [
        ...prev,
        makeLine("input", value, {
          user: currentPrompt.user,
          host: currentPrompt.host,
          cwd: currentPrompt.cwd,
          root: currentPrompt.root,
        }),
      ]);
      addToHistory(value);
      setHistoryIndex(-1);
      setInput("");
      setSearchState(null);
      const outcome = await shell.execute(value);
      await applyOutcome(outcome);
    },
    [
      addToHistory,
      applyOutcome,
      passwordMode,
      setHistoryIndex,
      setInput,
      setLines,
      setPasswordMode,
      shell,
    ],
  );

  const startReverseSearch = useCallback(() => {
    setSearchState((prev) => ({
      query: prev?.query ?? "",
      original: prev?.original ?? input,
    }));
    searchIndexRef.current = 0;
    const entries = useStore.getState().history;
    if (entries.length > 0) {
      setInput(entries[0] ?? "");
      setHistoryIndex(0);
    }
  }, [input, setHistoryIndex, setInput]);

  const updateSearch = useCallback(
    (query: string) => {
      const entries = useStore.getState().history;
      const needle = query.toLowerCase();
      let idx = 0;
      while (
        idx < entries.length &&
        !(entries[idx] ?? "").toLowerCase().includes(needle)
      )
        idx++;
      searchIndexRef.current = idx;
      if (idx < entries.length) {
        setInput(entries[idx] ?? "");
        setHistoryIndex(idx);
      } else {
        setInput("");
      }
    },
    [setHistoryIndex, setInput],
  );

  const cycleSearch = useCallback(() => {
    const query = searchState?.query ?? "";
    const entries = useStore.getState().history;
    let idx = searchIndexRef.current + 1;
    const needle = query.toLowerCase();
    while (
      idx < entries.length &&
      !(entries[idx] ?? "").toLowerCase().includes(needle)
    )
      idx++;
    if (idx < entries.length) {
      searchIndexRef.current = idx;
      setInput(entries[idx] ?? "");
      setHistoryIndex(idx);
    }
  }, [searchState?.query, setHistoryIndex, setInput]);

  const cancelSearch = useCallback(() => {
    if (!searchState) return;
    setInput(searchState.original);
    setSearchState(null);
    setHistoryIndex(-1);
  }, [searchState, setHistoryIndex, setInput]);

  const handleCopyOutput = useCallback(async () => {
    const plain = useStore
      .getState()
      .lines.map((line) => {
        if (line.kind === "input" && line.prompt) {
          const symbol = line.prompt.root ? "#" : "%";
          return `${line.prompt.user}@${line.prompt.host} ${line.prompt.cwd} ${symbol} ${line.text}`;
        }
        return stripAnsi(line.text);
      })
      .join("\n");
    try {
      await navigator.clipboard.writeText(plain);
      showStatus("Copied terminal output");
    } catch {
      showStatus("Clipboard unavailable");
    }
  }, [showStatus]);

  const moveCaret = useCallback((position: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.setSelectionRange(position, position);
    });
  }, []);

  const handleHistoryNav = useCallback(
    (direction: "up" | "down") => {
      const entries = history;
      if (!entries.length) return;
      if (direction === "up") {
        if (historyIndex === -1) {
          draftInputRef.current = input;
          setHistoryIndex(0);
          setInput(entries[0] ?? "");
        } else if (historyIndex + 1 < entries.length) {
          const next = historyIndex + 1;
          setHistoryIndex(next);
          setInput(entries[next] ?? "");
        }
      } else if (historyIndex !== -1) {
        if (historyIndex === 0) {
          setHistoryIndex(-1);
          setInput(draftInputRef.current);
        } else {
          const next = historyIndex - 1;
          setHistoryIndex(next);
          setInput(entries[next] ?? "");
        }
      }
      moveCaret(1e6);
    },
    [history, historyIndex, input, moveCaret, setHistoryIndex, setInput],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      const el = e.currentTarget;
      const value = input;
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? value.length;

      // font sizing like native Terminal
      if ((e.metaKey || e.ctrlKey) && ["+", "=", "-", "0"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "0") setTerminalFontSize(13);
        else if (e.key === "-") setTerminalFontSize(terminalFontSize - 1);
        else setTerminalFontSize(terminalFontSize + 1);
        return;
      }

      if (searchState) {
        if (
          e.key === "Escape" ||
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g")
        ) {
          e.preventDefault();
          cancelSearch();
        } else if (e.key === "Enter") {
          e.preventDefault();
          setSearchState(null);
        } else if (e.key === "Backspace") {
          e.preventDefault();
          const nextQuery = searchState.query.slice(0, -1);
          setSearchState({ ...searchState, query: nextQuery });
          searchIndexRef.current = 0;
          updateSearch(nextQuery);
        } else if (e.key === "r" && e.ctrlKey) {
          e.preventDefault();
          cycleSearch();
        } else if (
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          e.preventDefault();
          const nextQuery = searchState.query + e.key;
          setSearchState({ ...searchState, query: nextQuery });
          searchIndexRef.current = 0;
          updateSearch(nextQuery);
        } else if (e.key === "c" && e.ctrlKey) {
          e.preventDefault();
          cancelSearch();
        }
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        void submitLine(value);
        moveCaret(1e6);
        return;
      }

      if (e.key === "Tab") {
        e.preventDefault();
        if (passwordMode) return;
        const result: CompletionResult = shell.getCompletions(value, start);
        const applied = applyCompletion(value, start, result);
        if (applied.applied) {
          setInput(applied.input);
          moveCaret(applied.cursor);
        } else if (applied.list.length) {
          wasAtBottomRef.current = true;
          appendOutputLines([
            {
              text: formatCandidateColumns(applied.list),
              stream: "stdout",
            },
          ]);
        }
        return;
      }

      if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
        e.preventDefault();
        handleHistoryNav("up");
        return;
      }
      if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "n")) {
        e.preventDefault();
        handleHistoryNav("down");
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r") {
        e.preventDefault();
        startReverseSearch();
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (passwordMode) {
          shell.cancelPassword();
          setPasswordMode(false);
          setInput("");
          wasAtBottomRef.current = true;
          appendOutputLines([{ text: "^C", stream: "stderr" }]);
          return;
        }
        shell.cancelPassword();
        setSearchState(null);
        setInput("");
        setHistoryIndex(-1);
        if (value) {
          const currentPrompt = shell.getPrompt();
          setLines((prev) => [
            ...prev,
            makeLine("input", value + "^C", {
              user: currentPrompt.user,
              host: currentPrompt.host,
              cwd: currentPrompt.cwd,
              root: currentPrompt.root,
            }),
          ]);
        }
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setLines([]);
        setInput("");
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        setInput(value.slice(start));
        moveCaret(0);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setInput(value.slice(0, start));
        moveCaret(start);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        let cut = start;
        while (cut > 0 && /\s/.test(value[cut - 1] ?? "")) cut--;
        while (cut > 0 && !/\s/.test(value[cut - 1] ?? "")) cut--;
        setInput(value.slice(0, cut) + value.slice(end));
        moveCaret(cut);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        moveCaret(0);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        moveCaret(value.length);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        moveCaret(Math.max(0, start - 1));
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        moveCaret(Math.min(value.length, start + 1));
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (start === end && start < value.length) {
          setInput(value.slice(0, start) + value.slice(start + 1));
          moveCaret(start);
        }
        return;
      }
    },
    [
      appendOutputLines,
      cancelSearch,
      cycleSearch,
      handleHistoryNav,
      input,
      moveCaret,
      passwordMode,
      searchState,
      setHistoryIndex,
      setInput,
      setLines,
      setPasswordMode,
      setTerminalFontSize,
      shell,
      startReverseSearch,
      submitLine,
      terminalFontSize,
      updateSearch,
    ],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (searchState) {
        const nextQuery = e.target.value;
        setSearchState({ ...searchState, query: nextQuery });
        updateSearch(nextQuery);
        return;
      }
      setInput(e.target.value);
    },
    [searchState, setInput, updateSearch],
  );

  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      if (maximized) return;
      if ((e.target as HTMLElement).closest("button")) return;
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      initialPosRef.current = { ...position };
    },
    [maximized, position, setIsDragging],
  );

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      setPosition({
        x: initialPosRef.current.x + (e.clientX - dragStartRef.current.x),
        y: initialPosRef.current.y + (e.clientY - dragStartRef.current.y),
      });
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isDragging, setPosition, setIsDragging]);

  const handleResizeStart = useCallback(
    (e: React.PointerEvent) => {
      if (maximized) return;
      e.preventDefault();
      resizeRef.current = { startY: e.clientY, startHeight: terminalHeight };
      const target = e.currentTarget as HTMLElement;
      target.setPointerCapture(e.pointerId);
      const onMove = (ev: PointerEvent) => {
        if (!resizeRef.current) return;
        const next =
          resizeRef.current.startHeight +
          (ev.clientY - resizeRef.current.startY);
        const maxHeight =
          typeof window !== "undefined" ? window.innerHeight * 0.85 : 900;
        setTerminalHeight(Math.max(220, Math.min(maxHeight, next)));
      };
      const onUp = () => {
        resizeRef.current = null;
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("pointercancel", onUp);
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
      target.addEventListener("pointercancel", onUp);
    },
    [maximized, setTerminalHeight, terminalHeight],
  );

  const stopDragFocus = (e: React.MouseEvent) => {
    if (window.getSelection()?.toString()) return;
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("input") ||
      target.closest('[role="separator"]')
    )
      return;
    if (isExpanded && isIntroDone) inputRef.current?.focus();
  };

  const promptDisplay = searchState
    ? {
        user: "",
        host: "",
        cwd: "",
        root: false,
        home: prompt.home,
      }
    : prompt;

  return (
    <div
      data-terminal-window
      className={cn(
        "relative",
        maximized
          ? "fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-6 bg-background/75 backdrop-blur-sm"
          : "w-full max-w-7xl",
      )}
    >
      <div
        className={cn(
          "glass rounded-xl p-3 sm:p-4 transition-all duration-300",
          maximized ? "w-full h-full flex flex-col min-h-0" : "w-full",
        )}
      >
        <section className="font-mono flex flex-col min-h-0 flex-1">
          <SectionHeader
            title="Terminal"
            isExpanded={isExpanded}
            onToggle={() => setIsExpanded(!isExpanded)}
          />
          <div
            className={cn(
              "transition-all duration-300 ease-in-out",
              isExpanded
                ? "opacity-100"
                : "opacity-0 max-h-0 overflow-hidden pointer-events-none",
            )}
          >
            <div
              className={cn(
                "w-full bg-white/85 dark:bg-[#0b0b0c]/95 backdrop-blur-xl rounded-lg shadow-2xl overflow-hidden border border-zinc-200/80 dark:border-white/10 text-sm select-text relative z-10 flex flex-col",
                maximized ? "h-full" : "",
                isDragging ? "cursor-grabbing z-50 shadow-foreground/20" : "",
              )}
              style={{
                ...(maximized ? {} : { height: terminalHeight }),
                transform: maximized
                  ? undefined
                  : `translate(${position.x}px, ${position.y}px)`,
                transition: isDragging
                  ? "none"
                  : "transform 0.1s ease-out, height 0.15s ease-out",
                fontFamily:
                  "'JetBrains Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
              }}
              onClick={stopDragFocus}
            >
              <TerminalHeader
                onMouseDown={handleDragStart}
                maximized={maximized}
                onClose={() => setHeroViewMode("profile")}
                onMinimize={() => setIsExpanded(false)}
                onMaximize={() => setMaximized((prev) => !prev)}
                onResetPosition={() => setPosition({ x: 0, y: 0 })}
                isRoot={prompt.root}
                onCopy={() => void handleCopyOutput()}
                fontSize={terminalFontSize}
                onFontChange={(delta) =>
                  setTerminalFontSize(terminalFontSize + delta)
                }
              />
              <div
                ref={containerRef}
                data-terminal-output
                onScroll={(e) => {
                  const el = e.currentTarget;
                  wasAtBottomRef.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                }}
                className="p-4 sm:p-5 flex-1 min-h-0 overflow-y-auto overflow-x-auto custom-scrollbar leading-relaxed tracking-wide select-text"
                style={{ fontSize: `${terminalFontSize}px` }}
              >
                {lines.map((line) => {
                  if (line.kind === "input") {
                    const p = line.prompt ?? prompt;
                    const symbol = p.root ? "#" : "%";
                    return (
                      <div
                        key={line.id}
                        className="whitespace-pre-wrap break-words mb-0.5"
                      >
                        <span className="select-none">
                          <span
                            className={
                              p.root ? "text-red-500" : "text-green-500"
                            }
                          >
                            {p.user}@{p.host}
                          </span>{" "}
                          <span className="text-cyan-600 dark:text-cyan-400">
                            {p.cwd}
                          </span>{" "}
                          <span
                            className={
                              p.root ? "text-red-500" : "text-foreground"
                            }
                          >
                            {symbol}
                          </span>{" "}
                        </span>
                        <span className="text-foreground font-semibold">
                          <AnsiText text={line.text} />
                        </span>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={line.id}
                      className={cn(
                        "whitespace-pre-wrap break-words mb-0.5",
                        line.kind === "stderr"
                          ? "text-red-500 dark:text-red-400"
                          : "text-foreground/90",
                      )}
                    >
                      <AnsiText text={line.text} />
                    </div>
                  );
                })}
                {isIntroDone && (
                  <div className="flex items-start gap-2 mt-1 flex-wrap sm:flex-nowrap">
                    {searchState ? (
                      <span className="text-yellow-600 dark:text-yellow-400 shrink-0 select-none">
                        (bck-i-search) `{searchState.query}&apos;:
                      </span>
                    ) : (
                      <PromptLabel
                        prompt={promptDisplay}
                        passwordMode={passwordMode}
                      />
                    )}
                    <input
                      ref={inputRef}
                      type={passwordMode ? "password" : "text"}
                      value={input}
                      onChange={handleChange}
                      onKeyDown={handleKeyDown}
                      aria-label={
                        passwordMode
                          ? "sudo password prompt"
                          : "Terminal command input"
                      }
                      aria-describedby="terminal-help"
                      className="bg-transparent border-none outline-none text-foreground flex-1 min-w-[4ch] font-semibold focus:ring-0 p-0 m-0 caret-foreground font-mono"
                      style={{ fontSize: `${terminalFontSize}px` }}
                      autoFocus
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      enterKeyHint="send"
                      placeholder={passwordMode ? "••••••••" : ""}
                    />
                    {passwordMode && input.length === 0 && (
                      <span className="animate-pulse text-foreground select-none">
                        ▊
                      </span>
                    )}
                  </div>
                )}
                <span id="terminal-help" className="sr-only">
                  Use Tab to complete, Up and Down for history, Ctrl+R to search
                  history, Ctrl+C to cancel, Ctrl+L to clear, and type help for
                  all commands.
                </span>
              </div>
              {!maximized && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize terminal"
                  title="Drag to resize terminal"
                  onPointerDown={handleResizeStart}
                  onDoubleClick={() => setTerminalHeight(420)}
                  className="h-2.5 shrink-0 cursor-ns-resize touch-none flex items-center justify-center border-t border-zinc-200/70 dark:border-white/5 bg-zinc-50/70 dark:bg-white/[0.03] hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] transition-colors"
                >
                  <span
                    aria-hidden="true"
                    className="w-8 h-0.5 rounded-full bg-zinc-400/60 dark:bg-zinc-600"
                  />
                </div>
              )}
            </div>
          </div>
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2 text-[11px] font-mono text-zinc-500 dark:text-zinc-400"
            >
              {statusMessage}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
