"use client";

import { cn } from "@my-day/ui";
import { X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { NAV, isActivePath } from "./nav";

const TABS_KEY = "my-day:tabs";
const HOME = "/";

const ITEMS = new Map(NAV.flatMap((group) => group.items.map((item) => [item.href, item] as const)));

function normalize(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const href of list) {
    if (ITEMS.has(href) && !seen.has(href)) {
      seen.add(href);
      out.push(href);
    }
  }
  return out.length > 0 ? out : [HOME];
}

function readTabs(): string[] {
  if (typeof window === "undefined") return [HOME];
  try {
    const raw = window.localStorage.getItem(TABS_KEY);
    if (!raw) return [HOME];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [HOME];
    const valid = parsed.filter((href): href is string => typeof href === "string" && ITEMS.has(href));
    return normalize([HOME, ...valid]);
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

/**
 * Zed-style tab strip: dense flat tabs for visited routes, pinned Home tab,
 * hairline separators, accent top marker on the active tab. Locally persisted
 * so the offline desktop client reopens the same working set.
 */
export function TabStrip() {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [tabs, setTabs] = useState<string[]>([HOME]);

  useEffect(() => {
    setTabs((prev) => {
      const base = readTabs();
      const next = base.includes(pathname) ? base : normalize([...base, pathname]);
      if (next.length === prev.length && next.every((href, i) => href === prev[i])) return prev;
      persistTabs(next);
      return next;
    });
  }, [pathname]);

  const closeTab = (href: string) => {
    if (href === HOME) return;
    const index = tabs.indexOf(href);
    const next = normalize(tabs.filter((tab) => tab !== href));
    persistTabs(next);
    setTabs(next);
    if (href === pathname) {
      const target = next[Math.min(Math.max(index, 0), next.length - 1)] ?? HOME;
      router.push(target);
    }
  };

  return (
    <nav
      aria-label={t("shell.tabsLabel")}
      className="sticky top-11 z-20 flex h-8 items-stretch overflow-x-auto border-b border-line bg-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((href) => {
        const item = ITEMS.get(href);
        if (!item) return null;
        const Icon = item.icon;
        const active = isActivePath(pathname, href);
        const label = t(item.label);
        return (
          <div
            key={href}
            className={cn(
              "group/tab relative flex h-full shrink-0 items-center border-r border-line transition-colors",
              active ? "bg-bg text-fg" : "text-muted hover:bg-hover hover:text-fg",
            )}
          >
            {active && <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-accent" />}
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className="flex h-full items-center gap-1.5 py-0 pr-1.5 pl-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:ring-inset"
            >
              <Icon className={cn("h-3.5 w-3.5 shrink-0", active ? "text-accent-strong" : "opacity-80")} aria-hidden />
              <span className="max-w-36 truncate">{label}</span>
            </Link>
            {href !== HOME ? (
              <button
                type="button"
                aria-label={t("shell.closeTab", { label })}
                onClick={() => closeTab(href)}
                className={cn(
                  "-ml-0.5 mr-1 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted transition-opacity hover:bg-hover hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong",
                  active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100",
                )}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            ) : (
              <span className="mr-2" aria-hidden />
            )}
          </div>
        );
      })}
    </nav>
  );
}
