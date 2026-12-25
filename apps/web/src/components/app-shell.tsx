"use client";

import { ApiError } from "@my-day/api-client";
import { Button, DropdownMenu, Skeleton, StateMessage, Tooltip, cn, menuItemClass } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, ChevronRight, ChevronsLeft, LogOut, Menu, Moon, Palette, Search, Settings, Sun, Sunrise, X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { flushPendingDeletes } from "@/lib/undoable-delete";
import { useModalFocus } from "@/lib/use-modal-focus";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";
import { ACCENTS, useUi, type Accent } from "@/stores/ui";
import { CommandPalette } from "./command-palette";
import { LanguageSwitcher } from "./language-switcher";
import { NAV, isActivePath } from "./nav";
import { TabStrip } from "./tab-strip";

const ACCENT_CYCLE: Accent[] = ["none", ...ACCENTS];

/** Text that fades out while the sidebar narrows to the icon rail. It stays in the DOM, so it still names its link. */
const railText = (collapsed: boolean) =>
  cn(
    "whitespace-nowrap transition-[opacity,transform] duration-[var(--t-fast)] ease-[var(--ease)]",
    collapsed ? "-translate-x-1 opacity-0" : "delay-75",
  );

function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className={cn(
          "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-btn text-btn-fg transition-opacity duration-[var(--t-fast)] ease-[var(--ease)]",
          collapsed && "opacity-0",
        )}
      >
        <Sunrise className="h-3.5 w-3.5" aria-hidden />
      </span>
      <span className={cn("text-[13px] font-semibold tracking-tight text-fg", railText(collapsed))}>My Day</span>
    </span>
  );
}

function NavList({ collapsed = false, counts }: { collapsed?: boolean; counts?: Record<string, number> }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  const [pill, setPill] = useState<{ top: number; height: number; visible: boolean } | null>(null);
  // The first placement must not slide in from the top.
  const [pillReady, setPillReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const link = activeRef.current;
      if (link && link.offsetHeight > 0) setPill({ top: link.offsetTop, height: link.offsetHeight, visible: true });
      else setPill((prev) => prev && { ...prev, visible: false });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (navRef.current) ro.observe(navRef.current);
    return () => ro.disconnect();
  }, [pathname]);

  const placed = pill !== null;
  useEffect(() => {
    if (!placed) return;
    const raf = requestAnimationFrame(() => setPillReady(true));
    return () => cancelAnimationFrame(raf);
  }, [placed]);

  return (
    <nav ref={navRef} aria-label={t("nav.mainLabel")} className="relative flex-1 overflow-y-auto overflow-x-hidden p-2">
      {pill && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-2 top-0 rounded-md bg-active",
            pillReady && "transition-[transform,opacity] duration-[var(--t-base)] ease-[var(--ease)]",
            !pill.visible && "opacity-0",
          )}
          style={{ height: pill.height, transform: `translateY(${pill.top}px)` }}
        >
          <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent-strong" />
        </span>
      )}
      {NAV.map((group, gi) => (
        <div key={group.section} className={cn(gi > 0 && "mt-3")}>
          {/* Same height in both states, so the icons do not move when the sidebar collapses. */}
          <div className="relative mb-1 flex h-4 items-center px-3">
            <p className={cn("text-[9.5px] font-semibold tracking-[0.14em] text-muted uppercase", railText(collapsed))}>
              {t(group.section)}
            </p>
            {gi > 0 && (
              <span
                aria-hidden
                className={cn(
                  "absolute inset-x-2 top-1/2 h-px bg-line transition-opacity duration-[var(--t-fast)] ease-[var(--ease)]",
                  !collapsed && "opacity-0",
                )}
              />
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon: LucideIcon = item.icon;
              const count = counts?.[item.href] ?? 0;
              return (
                <Link
                  key={item.href}
                  ref={active ? activeRef : undefined}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? t(item.label) : undefined}
                  className={cn(
                    "group/nav relative flex h-10 items-center gap-2.5 overflow-hidden rounded-md px-3 text-[12.5px] transition-colors duration-[var(--t-fast)] ease-[var(--ease)] md:h-8",
                    active ? "font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-[color,transform] duration-[var(--t-fast)] ease-[var(--ease)]",
                      "motion-safe:group-hover/nav:scale-110 motion-safe:group-active/nav:scale-95",
                      active && "text-accent-strong",
                    )}
                    aria-hidden
                  />
                  {/* Fixed width: the label is clipped as the rail narrows and never re-wraps. */}
                  <span className={cn("w-[8.25rem] shrink-0", railText(collapsed))}>
                    <span className="block truncate transition-transform duration-[var(--t-fast)] ease-[var(--ease)] motion-safe:group-hover/nav:translate-x-0.5">
                      {t(item.label)}
                    </span>
                  </span>
                  {count > 0 && (
                    <span className={cn("absolute right-3 font-mono text-[10.5px] tabular-nums", railText(collapsed))}>
                      {count > 9 ? "9+" : count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

const DRAWER_EXIT_MS = 180;

/** True while `open`, and for `ms` after it turns false, so a closing panel can play its exit. */
function useDelayedUnmount(open: boolean, ms: number): boolean {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const id = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(id);
  }, [open, ms]);
  return open || mounted;
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { t } = useI18n();
  const { navOpen, setNavOpen, sidebarCollapsed, toggleSidebar, setPaletteOpen, theme, setTheme, accent, setAccent } = useUi();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me, retry: false });
  const unread = useQuery({ queryKey: ["notifications-unread"], queryFn: api.notifications.unreadCount });

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.isUnauthorized) router.replace("/login");
  }, [me.error, router]);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname, setNavOpen]);

  // ⌘K / Ctrl+K opens the command palette.
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setPaletteOpen]);

  // Mobile drawer: Escape closes, Tab stays inside, focus returns to the opener.
  const drawerRef = useRef<HTMLDivElement>(null);
  useModalFocus(drawerRef, navOpen, () => setNavOpen(false));
  const reducedMotion = usePrefersReducedMotion();
  const drawerMounted = useDelayedUnmount(navOpen, reducedMotion ? 0 : DRAWER_EXIT_MS);

  const resolvedDark = theme === "midnight" || theme === "graphite";
  const nextAccent = ACCENT_CYCLE[(ACCENT_CYCLE.indexOf(accent) + 1) % ACCENT_CYCLE.length] ?? "none";

  const logout = useMutation({
    mutationFn: async () => {
      await flushPendingDeletes();
      return api.auth.logout();
    },
    onSuccess: () => {
      qc.clear();
      router.replace("/login");
    },
  });

  if (me.isPending)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Skeleton className="h-8 w-48" />
      </div>
    );

  if (me.error) {
    if (me.error instanceof ApiError && me.error.isUnauthorized) return null;
    return (
      <main className="mx-auto max-w-md p-8">
        <StateMessage
          tone="error"
          title={t("shell.profileLoadFailed")}
          hint={me.error.message}
          action={<Button variant="outline" onClick={() => me.refetch()}>{t("shell.retry")}</Button>}
        />
      </main>
    );
  }

  const unreadCount = unread.data?.count ?? 0;
  const currentLabelKey: MessageKey | undefined = NAV.flatMap((g) => g.items).find((i) => isActivePath(pathname, i.href))?.label;
  const initial = me.data?.name?.charAt(0)?.toUpperCase() ?? "U";

  const userFooter = (collapsed: boolean) => (
    <div className="flex flex-col border-t border-line px-3.5 py-2.5">
      <div className="flex items-center gap-2 overflow-hidden">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-accent/20 text-[11px] font-semibold text-fg" aria-hidden>
          {initial}
        </span>
        <span className={cn("w-[9.25rem] shrink-0", railText(collapsed))}>
          <span className="block truncate text-[12.5px] font-medium text-fg">{me.data?.name}</span>
          <span className="block truncate text-[11px] text-muted">{me.data?.email}</span>
        </span>
      </div>
      <div
        className={cn(
          "-mx-0.5 grid transition-[grid-template-rows,opacity,visibility] duration-[var(--t-base)] ease-[var(--ease)]",
          collapsed ? "invisible grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
        )}
      >
        {/* The padding keeps the focus ring inside the clipped area. */}
        <div className="overflow-hidden px-0.5">
          <LanguageSwitcher className="mt-2 mb-0.5 h-10 w-full md:h-8" />
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="mt-1.5 h-10 w-full justify-start gap-2.5 overflow-hidden px-1.5 text-xs text-muted hover:text-bad md:h-8"
        title={collapsed ? t("shell.signOut") : undefined}
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <LogOut className="h-4 w-4 shrink-0" aria-hidden />
        <span className={railText(collapsed)}>{logout.isPending ? t("shell.signingOut") : t("shell.signOut")}</span>
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[110] focus:rounded-md focus:bg-btn focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-btn-fg"
      >
        {t("shell.skipToContent")}
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-sidebar transition-[width] duration-[var(--t-base)] ease-[var(--ease)] motion-reduce:transition-none md:flex",
          sidebarCollapsed ? "w-14" : "w-[13.5rem]",
        )}
      >
        <div className="relative flex h-11 shrink-0 items-center border-b border-line px-[17px]">
          <span className="min-w-0 flex-1 overflow-hidden">
            <Logo collapsed={sidebarCollapsed} />
          </span>
          {/* Pinned to the right edge: it follows the edge and ends up centred on the rail, in place of the logo. */}
          <Tooltip className="absolute top-2 right-3.5" label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted"
              aria-label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}
              aria-expanded={!sidebarCollapsed}
              onClick={toggleSidebar}
            >
              <ChevronsLeft
                className={cn(
                  "h-4 w-4 transition-transform duration-[var(--t-base)] ease-[var(--ease)]",
                  sidebarCollapsed && "rotate-180",
                )}
                aria-hidden
              />
            </Button>
          </Tooltip>
        </div>
        <NavList collapsed={sidebarCollapsed} counts={{ "/notifications": unreadCount }} />
        {userFooter(sidebarCollapsed)}
      </aside>

      {/* Mobile drawer */}
      {drawerMounted && (
        <div ref={drawerRef} inert={!navOpen} className={cn("fixed inset-0 z-50 md:hidden", !navOpen && "pointer-events-none")}>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("shell.closeNav")}
            className={cn("absolute inset-0 h-full w-full cursor-pointer bg-black/60", navOpen ? "animate-content-in" : "animate-content-out")}
            onClick={() => setNavOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.mainLabel")}
            className={cn(
              "absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-sidebar shadow-dialog",
              navOpen ? "animate-drawer-in" : "animate-drawer-out",
            )}
          >
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-line pr-1 pl-[17px]">
              <Logo />
              <Button variant="ghost" size="icon" aria-label={t("shell.closeNav")} className="h-10 w-10" onClick={() => setNavOpen(false)}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <NavList counts={{ "/notifications": unreadCount }} />
            {userFooter(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 border-b border-line bg-card">
          <div className="flex h-11 items-center gap-2 px-3.5 sm:px-5">
            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 md:hidden"
              aria-expanded={navOpen}
              aria-label={t("shell.openNav")}
              onClick={() => setNavOpen(true)}
            >
              <Menu className="h-4 w-4" aria-hidden />
            </Button>
            <span className="md:hidden">
              <Logo />
            </span>

            {/* Breadcrumbs (≥md) */}
            <nav aria-label="breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[12.5px] md:flex">
              <Link href="/" className="shrink-0 text-muted transition-colors hover:text-fg">
                {t("nav.myDay")}
              </Link>
              {currentLabelKey && pathname !== "/" && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                  <span aria-current="page" className="truncate font-medium text-fg">
                    {t(currentLabelKey)}
                  </span>
                </>
              )}
            </nav>

            <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="hidden h-7 w-64 max-w-[40vw] cursor-pointer items-center gap-2 rounded-md border border-control bg-input px-2.5 text-[12.5px] text-muted transition-colors hover:border-accent-strong/60 hover:text-fg md:flex"
              >
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="flex-1 truncate text-left">{t("shell.searchPlaceholder")}</span>
                <kbd className="shrink-0 rounded-[3px] border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] font-medium">Ctrl K</kbd>
              </button>
              <Button variant="ghost" size="icon" className="h-10 w-10 md:hidden" aria-label={t("shell.search")} onClick={() => setPaletteOpen(true)}>
                <Search className="h-4 w-4" aria-hidden />
              </Button>

              <Tooltip label={t(resolvedDark ? "shell.themeToLight" : "shell.themeToDark")}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  aria-label={t(resolvedDark ? "shell.themeToLight" : "shell.themeToDark")}
                  onClick={() => setTheme(resolvedDark ? "cream" : "midnight")}
                >
                  {resolvedDark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
                </Button>
              </Tooltip>

              <Tooltip label={t("settings.accentLabel")}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  aria-label={t("settings.accentLabel")}
                  aria-pressed={accent !== "none"}
                  onClick={() => setAccent(nextAccent)}
                >
                  <Palette className={cn("h-4 w-4", accent !== "none" && "text-accent-strong")} aria-hidden />
                </Button>
              </Tooltip>

              <Link
                href="/notifications"
                aria-label={unreadCount > 0 ? t("shell.unreadCount", { count: unreadCount }) : t("shell.notificationsLabel")}
                className="relative inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
              >
                <Bell className="h-4 w-4" aria-hidden />
                {unreadCount > 0 && (
                  <span className="absolute top-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full border border-bad/60 bg-bad/15 px-1 font-mono text-[9.5px] font-semibold tabular-nums text-fg" aria-hidden>
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Link>

              <DropdownMenu
                triggerLabel={t("shell.account")}
                trigger={
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-accent/20 text-[11px] font-semibold text-fg" aria-hidden>
                    {initial}
                  </span>
                }
              >
                <div className="border-b border-line px-2.5 py-2">
                  <p className="truncate text-sm font-medium text-fg">{me.data?.name}</p>
                  <p className="truncate text-xs text-muted">{me.data?.email}</p>
                </div>
                <Link href="/settings" role="menuitem" className={menuItemClass}>
                  <Settings className="h-4 w-4 text-muted" aria-hidden />
                  {t("nav.settings")}
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  className={cn(menuItemClass, "text-bad")}
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  <LogOut className="h-4 w-4" aria-hidden />
                  {logout.isPending ? t("shell.signingOut") : t("shell.signOut")}
                </button>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <TabStrip />

        <main id="main-content" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <CommandPalette />
    </div>
  );
}
