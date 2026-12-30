"use client";

import { cn } from "@my-day/ui";
import { X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { PAGES, isActivePath } from "./nav";

const TABS_KEY = "my-day:tabs";
const HOME = "/";

const ITEMS = new Map(PAGES.map((item) => [item.href, item] as const));

/** Known pages only, each once, My Day always first. */
const normalize = (list: string[]) => [...new Set([HOME, ...list])].filter((href) => ITEMS.has(href));

function readTabs(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(TABS_KEY) ?? "[]");
    return normalize(Array.isArray(parsed) ? parsed.filter((href) => typeof href === "string") : []);
  } catch {
    return [HOME];
  }
}

function persistTabs(tabs: string[]) {
  try {
    window.localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
  } catch {
    // Storage can be unavailable in hardened/private contexts — tabs still work in memory.
  }
}

/** The pages that are open, as pills in the top bar. My Day stays; the set is stored, so the app reopens the same one. */
export function TabStrip() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [tabs, setTabs] = useState<string[]>([HOME]);
  const activeRef = useRef<HTMLDivElement>(null);
  const page = PAGES.find((item) => isActivePath(pathname, item.href))?.href;

  useEffect(() => {
    const next = normalize(page ? [...readTabs(), page] : readTabs());
    persistTabs(next);
    setTabs(next);
  }, [page]);

  // More pages than fit: keep the current one in sight.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [page, tabs]);

  const closeTab = (href: string) => {
    const index = tabs.indexOf(href);
    const next = tabs.filter((tab) => tab !== href);
    persistTabs(next);
    setTabs(next);
    if (href === page) router.push(next[Math.min(index, next.length - 1)] ?? HOME);
  };

  return (
    <nav
      aria-label={t("shell.tabsLabel")}
      data-pick="pill"
      // The fade at the end only covers the padding, unless there are more pages than fit.
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto scroll-pr-6 pr-6 [mask-image:linear-gradient(90deg,#000_calc(100%-24px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((href) => {
        const active = href === page;
        const name = t(ITEMS.get(href)!.label);
        return (
          <div key={href} ref={active ? activeRef : undefined} data-on={active || undefined} className="group/tab relative flex h-8 shrink-0 items-center rounded-full">
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-full items-center whitespace-nowrap rounded-full px-3 text-[13px] text-fg-2 transition-colors duration-200 hover:text-fg focus-visible:outline-offset-[-2px] aria-[current=page]:text-fg",
                active && href !== HOME && "pr-8",
              )}
            >
              {name}
            </Link>
            {href !== HOME && (
              <button
                type="button"
                aria-label={t("shell.closeTab", { label: name })}
                onClick={() => closeTab(href)}
                className={cn(
                  "absolute right-1 grid h-6 w-6 cursor-pointer place-items-center rounded-full text-fg-2 transition-opacity duration-200 hover:bg-hover hover:text-fg focus-visible:opacity-100",
                  !active && "bg-elevated opacity-0 group-hover/tab:opacity-100",
                )}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        );
      })}
    </nav>
  );
}
