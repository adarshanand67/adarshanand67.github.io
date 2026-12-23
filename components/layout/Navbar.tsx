"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Search,
  Book,
  FileText,
  MonitorPlay,
  Gamepad2,
} from "lucide-react";
import { ThemeToggle } from "@/components/features";
import { useStore } from "@/lib/store";
import { routes, NAV_ITEMS } from "@/lib/constants";
import { siteConfig } from "@/lib/config";

export function NavBrand() {
  const pathname = usePathname();
  const { setHeroViewMode } = useStore();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    setHeroViewMode("profile");
    if (pathname === routes.home) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <Link
      href={routes.home}
      onClick={handleClick}
      aria-label={`${siteConfig.author.name} home`}
      className="text-xl font-black tracking-tight flex items-center gap-3 mr-auto group cursor-pointer text-foreground"
    >
      <span
        aria-hidden="true"
        className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-zinc-800 flex items-center justify-center text-white rotate-3 group-hover:rotate-0 transition-transform duration-300 shadow-lg shadow-black/10"
      >
        ~
      </span>
      {siteConfig.author.name.split(" ")[0]}
    </Link>
  );
}

export function NavLinks({
  className,
  onItemClick,
}: {
  className?: string;
  onItemClick?: () => void;
}) {
  const pathname = usePathname();
  const iconMap: Record<string, any> = {
    Articles: FileText,
    Books: Book,
    Anime: MonitorPlay,
    Hobbies: Gamepad2,
  };

  const links = NAV_ITEMS.filter((item) => item.label !== "Home").map(
    (item) => ({
      ...item,
      icon: iconMap[item.label] || Book,
    }),
  );

  return (
    <div className={`flex items-center gap-1 md:gap-2 ${className || ""}`}>
      {links.map((link) => {
        const isActive =
          pathname === link.path || pathname.startsWith(`${link.path}/`);

        return (
          <Link
            key={link.label}
            href={link.path}
            onClick={onItemClick}
            aria-current={isActive ? "page" : undefined}
            className={`group relative flex items-center gap-2 px-4 py-2 rounded-xl transition-all duration-300 ${
              isActive
                ? "bg-foreground/5 text-foreground"
                : "text-foreground/60 hover:bg-foreground/5 hover:text-foreground"
            }`}
          >
            <link.icon
              size={18}
              aria-hidden="true"
              className="transition-transform duration-300 group-hover:scale-110 text-current"
            />
            <span
              className={`text-[11px] uppercase tracking-widest whitespace-nowrap ${
                isActive ? "font-black" : "font-bold"
              }`}
            >
              {link.label}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function NavActions({ isMounted }: { isMounted: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="flex items-center justify-center gap-2 h-10 w-10 lg:w-auto lg:px-3 rounded-xl hover:bg-foreground/5 text-foreground/70 hover:text-foreground transition-all border border-foreground/10"
        onClick={() => document.dispatchEvent(new Event("open-command-menu"))}
        aria-label="Search"
        title="Search (⌘K)"
      >
        {isMounted ? (
          <>
            <Search size={22} aria-hidden="true" className="text-current" />
            <span className="hidden lg:inline text-sm text-foreground/60">
              Search
            </span>
            <kbd className="hidden lg:inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono bg-foreground/5 border border-foreground/10 rounded">
              <span className="text-xs">⌘</span>K
            </kbd>
          </>
        ) : (
          <div className="w-5 h-5" />
        )}
      </button>
      <ThemeToggle />
    </div>
  );
}

export function Navbar() {
  const { isMounted, setIsMounted } = useStore();
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    const updateScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", updateScroll, { passive: true });
    updateScroll();
    return () => window.removeEventListener("scroll", updateScroll);
  }, [setIsMounted]);

  return (
    <>
      <div className="h-16 lg:h-20" aria-hidden="true" />

      {/* Mobile / tablet header */}
      <header className="fixed top-0 left-0 right-0 z-[60] lg:hidden border-b border-foreground/10 bg-white/80 dark:bg-black/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <NavBrand />
          <NavActions isMounted={isMounted} />
        </div>
      </header>

      {/* Desktop navigation */}
      <nav
        aria-label="Main navigation"
        className="hidden lg:block fixed top-0 left-0 right-0 z-[60] transition-all duration-300"
      >
        <div
          className={`mx-auto px-4 transition-all duration-500 ${isScrolled ? "py-3" : "py-4"}`}
        >
          <div
            className={`max-w-7xl mx-auto backdrop-blur-3xl bg-white/50 dark:bg-black/40 rounded-3xl border transition-all duration-700 ${isScrolled ? "border-foreground/10 shadow-2xl" : "border-foreground/5 shadow-xl"}`}
          >
            <div className="px-6 flex items-center justify-between h-20">
              <NavBrand />
              <div className="flex items-center gap-1">
                <NavLinks />
              </div>
              <NavActions isMounted={isMounted} />
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}
