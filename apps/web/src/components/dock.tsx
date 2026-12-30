"use client";

import { cn } from "@my-day/ui";
import { CalendarDays, Ellipsis, ListChecks, Plus, Sunrise, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { isActivePath } from "./nav";

const LEFT: Item[] = [
  { href: "/", label: "calendar.today", icon: Sunrise },
  { href: "/tasks", label: "nav.tasks", icon: ListChecks },
];
const RIGHT: Item[] = [
  { href: "/calendar", label: "nav.calendar", icon: CalendarDays },
  { href: "/more", label: "nav.more", icon: Ellipsis },
];
interface Item {
  href: string;
  label: MessageKey;
  icon: LucideIcon;
}

/** The phone's bottom bar. The focus page hides it, because that screen is for one thing. */
export function Dock() {
  const { t } = useI18n();
  const pathname = usePathname();
  const setAddOpen = useUi((s) => s.setAddOpen);
  if (pathname === "/focus") return null;

  const direct = [...LEFT, ...RIGHT].some((i) => isActivePath(pathname, i.href));
  const cell = (item: Item) => {
    const here = isActivePath(pathname, item.href);
    // Pages that are reached through "More" keep it lit.
    const on = here || (item.href === "/more" && !direct);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={here ? "page" : undefined}
        data-on={on || undefined}
        className={cn("dock-item flex h-full flex-col items-center justify-center gap-0.5 rounded-[26px] text-[11px] font-medium text-fg-2 transition-colors duration-200", on && "text-fg")}
      >
        <item.icon className={cn("h-[22px] w-[22px]", on && "text-accent-strong")} strokeWidth={1.75} aria-hidden />
        {t(item.label)}
      </Link>
    );
  };

  return (
    <nav
      aria-label={t("nav.mainLabel")}
      data-nav
      data-pick="dock"
      className="animate-dock-in fixed inset-x-3.5 bottom-[var(--dock-gap)] z-40 grid h-[66px] grid-cols-5 items-center rounded-[33px] border border-line bg-card shadow-pop dark:border-transparent dark:bg-elevated md:hidden"
    >
      {LEFT.map(cell)}
      <button
        type="button"
        aria-label={t("shell.add")}
        onClick={() => setAddOpen(true)}
        className="m-auto grid h-[50px] w-[50px] cursor-pointer place-items-center rounded-full bg-btn text-btn-fg [transition:transform_0.35s_var(--spring)] active:scale-90"
      >
        <Plus className="h-[22px] w-[22px]" aria-hidden />
      </button>
      {RIGHT.map(cell)}
    </nav>
  );
}
