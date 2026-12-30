import {
  Bell, BellRing, CalendarDays, FolderKanban, LayoutGrid, ListChecks, NotebookPen,
  PlugZap, Repeat, Settings, Sparkles, Sunrise, Timer, TrendingUp, type LucideIcon,
} from "lucide-react";
import type { MessageKey } from "@/lib/i18n";

export interface NavItem {
  href: string;
  label: MessageKey;
  icon: LucideIcon;
  /** What the icon does once when it is pointed at or picked: --ix and --iy move, --ir turns, --is scales (globals.css). */
  act: Partial<Record<`--i${"x" | "y" | "r" | "s"}`, string>>;
  /** A movement of its own instead of the there-and-back one. */
  kind?: "turn" | "bell";
}

/** The menu, in groups. Single source of truth for the sidebar, the phone's "More" page, the open pages and the palette. */
export const NAV: NavItem[][] = [
  [
    { href: "/", label: "nav.myDay", icon: Sunrise, act: { "--iy": "-3px" } },
    { href: "/focus", label: "nav.focus", icon: Timer, act: { "--ir": "22deg" } },
    { href: "/tasks", label: "nav.tasks", icon: ListChecks, act: { "--ix": "3px" } },
    { href: "/calendar", label: "nav.calendar", icon: CalendarDays, act: { "--iy": "-2px", "--is": "1.1" } },
    { href: "/plans", label: "nav.plans", icon: LayoutGrid, act: { "--is": "0.8" } },
  ],
  [
    { href: "/habits", label: "nav.habits", icon: Repeat, act: { "--ir": "180deg" }, kind: "turn" },
    { href: "/projects", label: "nav.projects", icon: FolderKanban, act: { "--ir": "-9deg", "--iy": "-1px" } },
    { href: "/notes", label: "nav.notes", icon: NotebookPen, act: { "--ir": "-14deg", "--ix": "1px" } },
    { href: "/reminders", label: "nav.reminders", icon: BellRing, act: {}, kind: "bell" },
  ],
  [
    { href: "/analytics", label: "nav.analytics", icon: TrendingUp, act: { "--ix": "2px", "--iy": "-3px" } },
    { href: "/ai", label: "nav.ai", icon: Sparkles, act: { "--ir": "20deg", "--is": "1.2" } },
    { href: "/integrations", label: "nav.integrations", icon: PlugZap, act: { "--ix": "2px", "--iy": "-2px", "--is": "1.08" } },
  ],
];

export const NOTIFICATIONS: NavItem = { href: "/notifications", label: "nav.notifications", icon: Bell, act: {}, kind: "bell" };
export const SETTINGS: NavItem = { href: "/settings", label: "nav.settings", icon: Settings, act: { "--ir": "180deg" }, kind: "turn" };

/** Every destination, also those that are not in the menu groups. */
export const PAGES: NavItem[] = [...NAV.flat(), NOTIFICATIONS, SETTINGS];

/** True for the item's own page and the pages under it (/projects/view belongs to /projects). */
export const isActivePath = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
