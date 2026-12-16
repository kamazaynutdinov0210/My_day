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
import { useEffect, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useUi } from "@/stores/ui";
import { CommandPalette } from "./command-palette";
import { LanguageSwitcher } from "./language-switcher";
import { NAV } from "./nav";
import { TabStrip } from "./tab-strip";

function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-fg shadow-card">
        <Sunrise className="h-[18px] w-[18px]" aria-hidden />
      </span>
      {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-fg">My Day</span>}
    </span>
  );
}

function NavList({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { t } = useI18n();
  return (
    <nav aria-label={t("nav.mainLabel")} className="flex-1 overflow-y-auto px-2.5 py-3">
      {NAV.map((group, gi) => (
        <div key={group.section} className={cn(gi > 0 && "mt-5")}>
          {collapsed ? (
            gi > 0 && <div className="mx-3 mb-2 border-t border-line" aria-hidden />
          ) : (
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-widest text-muted uppercase">
              {t(group.section)}
            </p>
          )}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = pathname === item.href;
              const Icon: LucideIcon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  aria-label={collapsed ? t(item.label) : undefined}
                  title={collapsed ? t(item.label) : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-150",
                    collapsed && "justify-center px-0",
                    "hover:bg-raised hover:text-fg",
                    active ? "bg-raised font-medium text-fg shadow-card" : "text-muted",
                  )}
                >
                  <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-accent" : "opacity-80")} aria-hidden />
                  {!collapsed && <span className="truncate">{t(item.label)}</span>}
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
  const { navOpen, setNavOpen, sidebarCollapsed, toggleSidebar, setPaletteOpen, accent, setAccent, hydrateAccent } = useUi();
  useEffect(() => {
    hydrateAccent();
  }, [hydrateAccent]);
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

  // Escape closes the mobile drawer.
  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navOpen, setNavOpen]);

  const pref = me.data?.themePreference;
  useEffect(() => {
    if (!pref) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = pref === "system" ? (mq.matches ? "dark" : "light") : pref;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [pref]);

  const resolvedDark =
    pref === "system"
      ? typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
      : pref !== "light";

  const themeMut = useMutation({
    mutationFn: (next: "dark" | "light") => api.users.updateMe({ themePreference: next as never }),
    onSuccess: (_data, next) => {
      document.documentElement.dataset.theme = next;
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const logout = useMutation({
    mutationFn: api.auth.logout,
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
  const currentLabelKey: MessageKey | undefined = NAV.flatMap((g) => g.items).find((i) => i.href === pathname)?.label;
  const initial = me.data?.name?.charAt(0)?.toUpperCase() ?? "U";

  const userFooter = (collapsed: boolean) => (
    <div className={cn("flex flex-col gap-2.5", collapsed ? "items-center" : "")}>
      <div className={cn("flex items-center gap-2.5", collapsed && "flex-col")}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent" aria-hidden>
          {initial}
        </span>
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-fg">{me.data?.name}</span>
            <span className="block truncate text-xs text-muted">{me.data?.email}</span>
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
          className="h-8 w-full justify-start text-xs text-muted hover:text-bad"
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
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[110] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-fg"
      >
        {t("shell.skipToContent")}
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 motion-reduce:transition-none md:flex",
          sidebarCollapsed ? "w-[4.25rem]" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex items-center border-b border-line px-4 py-3.5",
            sidebarCollapsed ? "flex-col gap-3" : "justify-between",
          )}
        >
          <Logo collapsed={sidebarCollapsed} />
          <Tooltip label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted"
              aria-label={t(sidebarCollapsed ? "shell.expandSidebar" : "shell.collapseSidebar")}
              aria-expanded={!sidebarCollapsed}
              onClick={toggleSidebar}
            >
              {sidebarCollapsed ? <ChevronsRight className="h-4 w-4" aria-hidden /> : <ChevronsLeft className="h-4 w-4" aria-hidden />}
            </Button>
          </Tooltip>
        </div>
        <NavList collapsed={sidebarCollapsed} />
        <div className="border-t border-line px-3 py-3">{userFooter(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile drawer */}
      {navOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label={t("shell.closeNav")}
            className="absolute inset-0 h-full w-full cursor-pointer bg-black/60"
            onClick={() => setNavOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.mainLabel")}
            className="animate-drawer-in absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-line bg-surface shadow-dialog"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <Logo />
              <Button variant="ghost" size="icon" autoFocus aria-label={t("shell.closeNav")} onClick={() => setNavOpen(false)}>
                <X className="h-5 w-5" aria-hidden />
              </Button>
            </div>
            <NavList />
            <div className="border-t border-line px-4 py-3">{userFooter(false)}</div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 border-b border-line bg-surface">
          <div className="flex h-12 items-center gap-2 px-4 sm:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-expanded={navOpen}
              aria-label={t("shell.openNav")}
              onClick={() => setNavOpen(true)}
            >
              <Menu className="h-5 w-5" aria-hidden />
            </Button>
            <span className="md:hidden">
              <Logo />
            </span>

            {/* Breadcrumbs (≥md) */}
            <nav aria-label="breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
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

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="hidden h-8 w-72 max-w-[40vw] cursor-pointer items-center gap-2.5 rounded-md border border-line bg-bg px-3 text-sm text-muted transition-colors hover:border-accent/60 hover:text-fg md:flex"
              >
                <Search className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1 truncate text-left">{t("shell.searchPlaceholder")}</span>
                <kbd className="shrink-0 rounded border border-line bg-raised px-1.5 py-0.5 text-[10px] font-medium">Ctrl K</kbd>
              </button>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label={t("shell.search")} onClick={() => setPaletteOpen(true)}>
                <Search className="h-5 w-5" aria-hidden />
              </Button>

              <Tooltip label={t(resolvedDark ? "shell.themeToLight" : "shell.themeToDark")}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t(resolvedDark ? "shell.themeToLight" : "shell.themeToDark")}
                  disabled={themeMut.isPending}
                  onClick={() => themeMut.mutate(resolvedDark ? "light" : "dark")}
                >
                  {resolvedDark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
                </Button>
              </Tooltip>

              <Tooltip label={t(accent === "amber" ? "shell.accentToCool" : "shell.accentToAmber")}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t(accent === "amber" ? "shell.accentToCool" : "shell.accentToAmber")}
                  aria-pressed={accent === "amber"}
                  onClick={() => setAccent(accent === "amber" ? "cool" : "amber")}
                >
                  <Palette className={cn("h-5 w-5", accent === "amber" && "text-accent")} aria-hidden />
                </Button>
              </Tooltip>

              <Link
                href="/notifications"
                aria-label={unreadCount > 0 ? t("shell.unreadCount", { count: unreadCount }) : t("shell.notificationsLabel")}
                className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-fg"
              >
                <Bell className="h-5 w-5" aria-hidden />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-bad px-1 font-mono text-[10px] font-semibold tabular-nums text-white" aria-hidden>
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Link>

              <DropdownMenu
                triggerLabel={t("shell.account")}
                trigger={
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent" aria-hidden>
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
