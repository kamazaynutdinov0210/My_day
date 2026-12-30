"use client";

import { cn } from "@my-day/ui";
import { ChevronsLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { AccountMenu } from "./account-menu";
import { BrandMark } from "./public-page";
import { NAV, SETTINGS, isActivePath, type NavItem } from "./nav";

const ITEM =
  "nav-item relative flex h-[38px] w-full shrink-0 cursor-pointer items-center gap-3 rounded-md px-[11px] text-left text-[13.5px] text-fg-2 " +
  "transition-colors duration-200 hover:text-fg aria-[current=page]:font-medium aria-[current=page]:text-fg [@media(pointer:coarse)]:h-11";

/** The label stays in the page when the sidebar is folded, so it still names its link. Below `lg` there is only the icon rail. */
const label = (folded: boolean) => cn("truncate whitespace-nowrap transition-opacity duration-200 max-lg:opacity-0", folded && "opacity-0");

function NavLink({ item, folded }: { item: NavItem; folded: boolean }) {
  const { t } = useI18n();
  const active = isActivePath(usePathname(), item.href);
  return (
    <Link href={item.href} data-item data-icon={item.kind} aria-current={active ? "page" : undefined} title={t(item.label)} className={ITEM} style={item.act as CSSProperties}>
      <item.icon className={cn("nav-icon h-[18px] w-[18px] shrink-0", active && "text-accent-strong")} strokeWidth={1.75} aria-hidden />
      <span className={label(folded)}>{t(item.label)}</span>
    </Link>
  );
}

/** Desktop menu. Everything in it scrolls together, so nothing is cut off in a low window. */
export function Sidebar() {
  const { t } = useI18n();
  const folded = useUi((s) => s.sidebarCollapsed);
  const toggle = useUi((s) => s.toggleSidebar);
  const quiet = useUi((s) => s.quiet);

  return (
    <aside
      inert={quiet}
      className={cn(
        "sticky top-0 z-40 hidden h-dvh w-16 shrink-0 border-r border-line/70 bg-sidebar/60 [transition:width_0.42s_var(--ease),opacity_0.3s] md:block",
        !folded && "lg:w-[232px]",
        quiet && "w-0 border-transparent opacity-0 lg:w-0",
      )}
    >
      <nav
        aria-label={t("nav.mainLabel")}
        data-nav
        data-pick
        data-glide
        className="flex h-full flex-col overflow-y-auto overflow-x-hidden px-3 pb-2.5 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="mb-3.5 flex h-9 shrink-0 items-center gap-2.5 px-[7px]">
          <BrandMark />
          <span className={cn("text-[15px] font-semibold", label(folded))}>My Day</span>
        </div>

        {NAV.map((group, i) => (
          <div key={group[0]!.href} className={cn("flex shrink-0 flex-col", i > 0 && "mt-3.5")}>
            {group.map((item) => (
              <NavLink key={item.href} item={item} folded={folded} />
            ))}
          </div>
        ))}

        <div className="min-h-3.5 flex-1" />
        <button type="button" data-item title={t(folded ? "shell.expandSidebar" : "shell.fold")} aria-expanded={!folded} onClick={toggle} className={cn(ITEM, "max-lg:hidden")}>
          <ChevronsLeft className={cn("h-[18px] w-[18px] shrink-0 [transition:transform_0.42s_var(--ease)]", folded && "rotate-180")} strokeWidth={1.75} aria-hidden />
          <span className={label(folded)}>{t(folded ? "shell.expandSidebar" : "shell.fold")}</span>
        </button>
        <NavLink item={SETTINGS} folded={folded} />
        <div className="mt-2 shrink-0">
          <AccountMenu folded={folded} />
        </div>
      </nav>
    </aside>
  );
}
