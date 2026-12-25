"use client";

import { ApiError } from "@my-day/api-client";
import { Button, DropdownMenu, Skeleton, StateMessage, Tooltip, cn, menuItemClass } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell, ChevronRight, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, Palette, Search, Settings, Sun, Sunrise, X,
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

function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-btn text-btn-fg">
        <Sunrise className="h-3.5 w-3.5" aria-hidden />
      </span>
      {!collapsed && <span className="text-[13px] font-semibold tracking-tight text-fg">My Day</span>}
    </span>
  );
}

function NavList({
  collapsed = false,
  onNavigate,
  counts,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  counts?: Record<string, number>;
}) {
  const pathname = usePathname();
  const { t } = useI18n();
  const reduced = usePrefersReducedMotion();
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(null);
  const [indicatorReady, setIndicatorReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const nav = navRef.current;
      const link = activeRef.current;
      if (!nav || !link) {
        setIndicator(null);
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const linkRect = link.getBoundingClientRect();
      if (linkRect.height === 0) return;
      const height = Math.min(18, Math.max(10, linkRect.height - 8));
      setIndicator({
        top: linkRect.top - navRect.top + nav.scrollTop + (linkRect.height - height) / 2,
        height,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (navRef.current) ro.observe(navRef.current);
    if (!reduced) {
      const raf = requestAnimationFrame(() => setIndicatorReady(true));
      window.addEventListener("resize", measure);
      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        window.removeEventListener("resize", measure);
      };
    }
    window.addEventListener("resize", measure);
    setIndicatorReady(true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [pathname, collapsed, reduced]);

  return (
    <nav ref={navRef} aria-label={t("nav.mainLabel")} className="relative flex-1 overflow-y-auto px-2 py-2">
      {indicator && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 w-0.5 rounded-full bg-accent-strong"
          style={{
            top: indicator.top,
            height: indicator.height,
            transition: indicatorReady
              ? "top var(--t-base) var(--ease), height var(--t-fast) var(--ease)"
              : "none",
          }}
        />
      )}
      {NAV.map((group, gi) => (
        <div key={group.section} className={cn(gi > 0 && "mt-3.5")}>
          {collapsed ? (
            gi > 0 && <div className="mx-2 mb-1.5 border-t border-line" aria-hidden />
          ) : (
            <p className="mb-1 px-2 text-[9.5px] font-semibold tracking-[0.14em] text-muted uppercase">
              {t(group.section)}
            </p>
          )}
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
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  aria-label={collapsed ? t(item.label) : undefined}
                  title={collapsed ? t(item.label) : undefined}
                  className={cn(
                    "relative flex h-7 items-center gap-2.5 rounded-md px-2 text-[12.5px] transition-[background-color,color] duration-[var(--t-fast)] ease-[var(--ease)]",
                    collapsed && "justify-center px-0",
                    "hover:bg-hover hover:text-fg",
                    active ? "bg-active font-medium text-fg" : "text-muted",
                  )}
                >
                  <Icon className={cn("h-[15px] w-[15px] shrink-0 transition-colors duration-[var(--t-fast)]", active ? "text-accent-strong" : "opacity-85")} aria-hidden />
                  {!collapsed && <span className="truncate">{t(item.label)}</span>}
                  {!collapsed && count > 0 && (
                    <span className="ml-auto font-mono text-[10.5px] tabular-nums text-muted">{count > 9 ? "9+" : count}</span>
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
    <div className={cn("flex flex-col gap-2", collapsed ? "items-center" : "")}>
      <div className={cn("flex items-center gap-2", collapsed && "flex-col")}>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-accent/20 text-[11px] font-semibold text-fg" aria-hidden>
          {initial}
        </span>
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-medium text-fg">{me.data?.name}</span>
            <span className="block truncate text-[11px] text-muted">{me.data?.email}</span>
          </span>
        )}
      </div>
      {!collapsed && <LanguageSwitcher className="w-full" />}
      {collapsed ? (
        <Tooltip label={t("shell.signOut")}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("shell.signOut")}
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
            className="text-muted hover:text-bad"
          >
            <LogOut className="h-4 w-4" aria-hidden />
          </Button>
        </Tooltip>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-full justify-start text-xs text-muted hover:text-bad"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          {logout.isPending ? t("shell.signingOut") : t("shell.signOut")}
        </Button>
      )}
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
        <div
          className={cn(
            "flex items-center border-b border-line",
            sidebarCollapsed ? "flex-col gap-2 px-2 py-2.5" : "h-11 justify-between px-3.5",
          )}
        >
          <Logo collapsed={sidebarCollapsed} />
          <Tooltip label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted"
              aria-label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}
              aria-expanded={!sidebarCollapsed}
              onClick={toggleSidebar}
            >
              {sidebarCollapsed ? <ChevronsRight className="h-4 w-4" aria-hidden /> : <ChevronsLeft className="h-4 w-4" aria-hidden />}
            </Button>
          </Tooltip>
        </div>
        <NavList collapsed={sidebarCollapsed} counts={{ "/notifications": unreadCount }} />
        <div className="border-t border-line px-2.5 py-2.5">{userFooter(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile drawer */}
      {navOpen && (
        <div ref={drawerRef} className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("shell.closeNav")}
            className="animate-content-in absolute inset-0 h-full w-full cursor-pointer bg-black/60"
            onClick={() => setNavOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.mainLabel")}
            className="animate-drawer-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-sidebar shadow-dialog"
          >
            <div className="flex h-11 items-center justify-between border-b border-line px-3.5">
              <Logo />
              <Button variant="ghost" size="icon" aria-label={t("shell.closeNav")} className="h-10 w-10" onClick={() => setNavOpen(false)}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <NavList counts={{ "/notifications": unreadCount }} />
            <div className="border-t border-line px-2.5 py-2.5">{userFooter(false)}</div>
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
                className="hidden h-7 w-64 max-w-[40vw] cursor-pointer items-center gap-2 rounded-md border border-line bg-input px-2.5 text-[12.5px] text-muted transition-colors hover:border-accent-strong/60 hover:text-fg md:flex"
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
                  onClick={() => setTheme(resolvedDark ? "porcelain" : "graphite")}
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
