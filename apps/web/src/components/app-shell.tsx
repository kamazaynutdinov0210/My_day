"use client";

import { ApiError } from "@my-day/api-client";
import { Button, Skeleton, StateMessage } from "@my-day/ui";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { AddDialog } from "./add-dialog";
import { CommandPalette } from "./command-palette";
import { Dock } from "./dock";
import { ReminderPopups } from "./reminder-popups";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";

/**
 * Frame of every signed-in page. Desktop: sidebar and top bar. Phone: a bottom bar, and each page brings its own title.
 * The window itself scrolls. Pages render one root element into #main-content, which is what page turns animate (lib/motion.ts).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { t } = useI18n();
  const setPaletteOpen = useUi((s) => s.setPaletteOpen);
  const me = useMe();
  const signedOut = me.error instanceof ApiError && me.error.isUnauthorized;

  useEffect(() => {
    if (signedOut) router.replace("/login");
  }, [signedOut, router]);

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

  if (me.isPending)
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Skeleton className="h-8 w-48 rounded-full" />
      </div>
    );

  if (me.error) {
    if (signedOut) return null;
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

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[110] focus:rounded-full focus:bg-btn focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-btn-fg"
      >
        {t("shell.skipToContent")}
      </a>
      <Sidebar />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex min-w-0 flex-1 flex-col px-4 pb-[calc(var(--dock)+1.75rem)] pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] md:px-7 md:pb-7 md:pt-2">
          <div id="main-content" tabIndex={-1} className="relative mx-auto flex w-full max-w-[1480px] flex-1 flex-col focus-visible:outline-none">
            {children}
          </div>
        </main>
      </div>
      {/* Installed on a phone, the page runs under the clock and battery icons: keep them readable. */}
      <div aria-hidden className="fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top,0px)] bg-bg/90 md:hidden" />
      <Dock />
      <AddDialog />
      <CommandPalette />
      <ReminderPopups />
    </div>
  );
}
