import {
  Bell, BellRing, CalendarDays, FolderKanban, LayoutGrid, ListChecks, NotebookPen,
  PlugZap, Repeat, Settings, Sparkles, Sunrise, TrendingUp, type LucideIcon,
} from "lucide-react";
import type { MessageKey } from "@/lib/i18n";

export interface NavItem {
  href: string;
  label: MessageKey;
  icon: LucideIcon;
}

/** Single source of truth for primary navigation (sidebar, mobile drawer, command palette). */
export const NAV: { section: MessageKey; items: NavItem[] }[] = [
  {
    section: "nav.workspace",
    items: [
      { href: "/", label: "nav.myDay", icon: Sunrise },
      { href: "/tasks", label: "nav.tasks", icon: ListChecks },
      { href: "/habits", label: "nav.habits", icon: Repeat },
      { href: "/projects", label: "nav.projects", icon: FolderKanban },
      { href: "/plans", label: "nav.plans", icon: LayoutGrid },
      { href: "/calendar", label: "nav.calendar", icon: CalendarDays },
      { href: "/notes", label: "nav.notes", icon: NotebookPen },
      { href: "/reminders", label: "nav.reminders", icon: BellRing },
      { href: "/settings", label: "nav.settings", icon: Settings },
    ],
  },
  {
    section: "nav.insights",
    items: [
      { href: "/notifications", label: "nav.notifications", icon: Bell },
      { href: "/analytics", label: "nav.analytics", icon: TrendingUp },
      { href: "/integrations", label: "nav.integrations", icon: PlugZap },
      { href: "/ai", label: "nav.ai", icon: Sparkles },
    ],
  },
];

/** True for the item's own page and the pages under it (/projects/view belongs to /projects). */
export const isActivePath = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
