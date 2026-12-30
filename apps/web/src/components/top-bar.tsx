"use client";

import { Button, Tooltip, buttonClass, cn } from "@my-day/ui";
import { Bell, Moon, Search, Sun } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useUnreadCount } from "@/lib/use-session";
import { DARK_THEMES, useUi } from "@/stores/ui";
import { TabStrip } from "./tab-strip";

export function BellLink({ className }: { className?: string }) {
  const { t } = useI18n();
  const unread = useUnreadCount();
  return (
    <Link
      href="/notifications"
      data-bell
      data-icon="bell"
      aria-label={unread > 0 ? t("shell.unreadCount", { count: unread }) : t("shell.notificationsLabel")}
      className={cn(buttonClass({ variant: "ghost", size: "icon" }), "nav-item relative", className)}
    >
      <Bell className="nav-icon h-[22px] w-[22px] md:h-[18px] md:w-[18px]" strokeWidth={1.75} aria-hidden />
      {unread > 0 && <span aria-hidden className="absolute right-2.5 top-[9px] h-2 w-2 rounded-full bg-tint-bad md:right-2 md:top-[7px]" />}
    </Link>
  );
}

/** Desktop top bar: open pages, search, light or dark, notifications. */
export function TopBar() {
  const { t } = useI18n();
  const { theme, setTheme, quiet, setPaletteOpen } = useUi();
  const [scrolled, setScrolled] = useState(false);
  const dark = DARK_THEMES.includes(theme);
  const themeLabel = t(dark ? "shell.themeToLight" : "shell.themeToDark");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      inert={quiet}
      className={cn(
        "sticky top-0 z-30 hidden h-14 shrink-0 items-center gap-1.5 border-b border-transparent pl-[22px] pr-[18px] md:flex",
        "[transition:height_0.42s_var(--ease),opacity_0.3s,background-color_0.25s,border-color_0.25s]",
        scrolled && "border-line/70 bg-bg/95",
        quiet && "h-0 overflow-hidden border-0 opacity-0",
      )}
    >
      <TabStrip />
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="ml-auto flex h-9 w-[230px] shrink-0 cursor-pointer items-center gap-2 rounded-full border border-control bg-sidebar pl-3.5 pr-3 text-[13px] text-fg-2 transition-colors duration-200 hover:text-fg"
      >
        <Search className="h-[15px] w-[15px] shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left">{t("shell.searchShort")}</span>
        <kbd className="font-sans text-xs">Ctrl K</kbd>
      </button>
      <Tooltip label={themeLabel} side="bottom-end">
        <Button variant="ghost" size="icon" aria-label={themeLabel} onClick={() => setTheme(dark ? "cream" : "midnight")}>
          {dark ? <Sun className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden /> : <Moon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />}
        </Button>
      </Tooltip>
      <BellLink />
    </header>
  );
}
