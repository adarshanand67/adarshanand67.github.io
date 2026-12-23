"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, FileText, BookOpen, Tv, Gamepad2 } from "lucide-react";
import { NAV_ITEMS, routes } from "@/lib/constants";

const iconMap: Record<string, any> = {
  Home,
  Articles: FileText,
  Books: BookOpen,
  Anime: Tv,
  Hobbies: Gamepad2,
};

export function MobileDock() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-[100] w-full"
    >
      <div className="bg-white/90 dark:bg-black/90 backdrop-blur-xl border-t border-gray-200 dark:border-gray-800 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-md mx-auto flex items-stretch justify-between gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = iconMap[item.label] || Home;
            const isActive =
              pathname === item.path ||
              (item.path !== routes.home && pathname.startsWith(`${item.path}/`));
            return (
              <Link
                key={item.label}
                href={item.path}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-1 min-w-0 min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] font-bold uppercase tracking-tight transition-colors ${
                  isActive
                    ? "bg-foreground/10 text-foreground"
                    : "text-foreground/60 hover:bg-foreground/5 hover:text-foreground"
                }`}
              >
                <Icon size={20} aria-hidden="true" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
