"use client";

import { Skeleton, cn } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, FileText, FolderKanban, ListChecks, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useDebounced } from "@/lib/use-debounced";
import { useUi } from "@/stores/ui";
import { NAV } from "./nav";

const ITEM_CLASS =
  "flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-fg transition-colors hover:bg-hover focus:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-2 py-2">
      <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

/**
 * ⌘K command palette: jump-to navigation plus live global search backed by
 * the real `/search` endpoint (tasks, projects, events, notes). Results link
 * to their module page — the API has no deep-linkable entity routes.
 */
export function CommandPalette() {
  const { t } = useI18n();
  const router = useRouter();
  const { paletteOpen, setPaletteOpen } = useUi();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query);
  const searching = debounced.trim().length >= 2;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (paletteOpen && !dialog.open) {
      setQuery("");
      dialog.showModal();
    }
    if (!paletteOpen && dialog.open) dialog.close();
  }, [paletteOpen]);

  const search = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => api.search(debounced.trim()),
    enabled: paletteOpen && searching,
    staleTime: 30_000,
  });

  const destinations = useMemo(() => {
    const all = NAV.flatMap((g) => g.items);
    const q = query.trim().toLowerCase();
    return q ? all.filter((item) => t(item.label).toLowerCase().includes(q)) : all;
  }, [query, t]);

  const go = (href: string) => {
    setPaletteOpen(false);
    router.push(href);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>("[data-palette-item]") ?? []);
    if (items.length === 0) return;
    e.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "ArrowDown"
        ? items[(index + 1) % items.length]
        : items[(index - 1 + items.length) % items.length];
    next?.focus();
  };

  const results = search.data;
  const hasResults =
    results &&
    (results.tasks.length > 0 || results.projects.length > 0 || results.events.length > 0 || results.notes.length > 0);
  const showEmpty = searching && !search.isPending && !search.isError && !hasResults && destinations.length === 0;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("shell.search")}
      onClose={() => setPaletteOpen(false)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setPaletteOpen(false);
      }}
      className="m-0 h-full max-h-none w-full max-w-none overflow-y-auto border-0 bg-transparent p-0 text-fg backdrop:bg-black/60"
    >
      <div className="flex min-h-full items-start justify-center px-4 pt-[10dvh] pb-8">
        <div
          ref={panelRef}
          onKeyDown={onKeyDown}
          className="animate-dialog-in w-[min(36rem,100%)] overflow-hidden rounded-lg border border-line bg-card shadow-dialog"
        >
          <div className="flex items-center gap-2.5 border-b border-line px-4">
            <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("shell.searchPlaceholder")}
              aria-label={t("shell.search")}
              className="h-12 w-full bg-transparent text-sm text-fg outline-none placeholder:text-muted focus-visible:-outline-offset-2"
            />
            <kbd className="shrink-0 rounded border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted">ESC</kbd>
          </div>

          <div className="max-h-[55dvh] overflow-y-auto" aria-busy={search.isFetching}>
            {destinations.length > 0 && (
              <Section title={t("shell.goTo")}>
                {destinations.map((item) => (
                  <button key={item.href} type="button" data-palette-item onClick={() => go(item.href)} className={ITEM_CLASS}>
                    <item.icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    <span className="flex-1">{t(item.label)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted" aria-hidden />
                  </button>
                ))}
              </Section>
            )}

            {searching && search.isPending && (
              <div className="space-y-2 px-5 py-4">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            )}

            {results && hasResults && (
              <>
                {results.tasks.length > 0 && (
                  <Section title={t("nav.tasks")}>
                    {results.tasks.map((task) => (
                      <button key={task.id} type="button" data-palette-item onClick={() => go("/tasks")} className={ITEM_CLASS}>
                        <ListChecks className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                        <span className="flex-1 truncate">{task.title}</span>
                      </button>
                    ))}
                  </Section>
                )}
                {results.projects.length > 0 && (
                  <Section title={t("nav.projects")}>
                    {results.projects.map((p) => (
                      <button key={p.id} type="button" data-palette-item onClick={() => go("/projects")} className={ITEM_CLASS}>
                        <FolderKanban className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                        <span className="flex-1 truncate">{p.name}</span>
                      </button>
                    ))}
                  </Section>
                )}
                {results.events.length > 0 && (
                  <Section title={t("nav.calendar")}>
                    {results.events.map((ev) => (
                      <button key={`${ev.id}-${ev.startAt}`} type="button" data-palette-item onClick={() => go("/calendar")} className={ITEM_CLASS}>
                        <CalendarDays className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                        <span className="flex-1 truncate">{ev.title}</span>
                      </button>
                    ))}
                  </Section>
                )}
                {results.notes.length > 0 && (
                  <Section title={t("nav.notes")}>
                    {results.notes.map((n) => (
                      <button key={n.id} type="button" data-palette-item onClick={() => go("/notes")} className={ITEM_CLASS}>
                        <FileText className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                        <span className="flex-1 truncate">{n.title}</span>
                      </button>
                    ))}
                  </Section>
                )}
              </>
            )}

            {showEmpty && <p className="px-5 py-6 text-center text-sm text-muted">{t("shell.searchEmpty")}</p>}
            {search.isError && (
              <p role="alert" className="px-5 py-6 text-center text-sm text-bad">
                {search.error.message}
              </p>
            )}
          </div>

          <p className={cn("border-t border-line px-4 py-2.5 text-[11px] text-muted")}>{t("shell.searchHint")}</p>
        </div>
      </div>
    </dialog>
  );
}
