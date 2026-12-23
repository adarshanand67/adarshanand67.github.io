"use client";

import { useEffect } from "react";
import { useStore, type TerminalLine } from "@/lib/store";
import { introLines } from "@/lib/constants";

export function TerminalPreloader() {
  const { isIntroDone, setLines, setIsIntroDone } = useStore();
  useEffect(() => {
    if (!isIntroDone) {
      const lines: TerminalLine[] = introLines().map((text, index) => ({
        id: `intro-${Date.now()}-${index}`,
        kind: "output",
        text,
      }));
      setLines(lines);
      setIsIntroDone(true);
    }
  }, [isIntroDone, setLines, setIsIntroDone]);
  return null;
}
