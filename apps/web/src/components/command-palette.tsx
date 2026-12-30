"use client";

import { Skeleton } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, FileText, FolderKanban, ListChecks, Plus, Search, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useDebounced } from "@/lib/use-debounced";
import { useUi } from "@/stores/ui";
import { OTHER_NEW } from "./add-dialog";
import { PAGES } from "./nav";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-2 pb-2">
      <p className="px-3 pb-1 pt-2 text-[12.5px] font-semibold text-muted">{title}</p>
      {children}
    </div>
  );
}

function Row({ icon: Icon, onClick, children }: { icon: LucideIcon; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-item
      onClick={onClick}
      className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-left text-[15px] text-fg focus-visible:outline-offset-[-2px] md:h-10 md:text-sm"
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

/**
 * Ctrl K: go to a page, start something new, or search everything (the real `/search` endpoint).
 * A result opens the thing itself, not only its page.
 */
export function CommandPalette() {
  const { t } = useI18n();
  const router = useRouter();
  const { paletteOpen, setPaletteOpen, setAddOpen, ask } = useUi();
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

  const { pages, creates } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const fits = (label: string) => !q || label.toLowerCase().includes(q);
    return {
      pages: PAGES.filter((item) => fits(t(item.label))),
      creates: OTHER_NEW.filter((item) => fits(t(item.label))),
    };
  }, [query, t]);
  const taskFits = !query.trim() || t("add.title").toLowerCase().includes(query.trim().toLowerCase());

  const go = (href: string) => {
    setPaletteOpen(false);
    router.push(href);
  };
  const open = (href: string, id: string, at?: string) => {
    ask({ href, open: id, at });
    go(href);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>("[data-item]") ?? []);
    if (items.length === 0) return;
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      items[0]?.click();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[Math.max(0, next)]?.focus();
  };

  const results = searching ? search.data : undefined;
  const hasResults =
    results &&
    (results.tasks.length > 0 || results.projects.length > 0 || results.events.length > 0 || results.notes.length > 0);
  const showEmpty = searching && !search.isPending && !search.isError && !hasResults && pages.length + creates.length === 0 && !taskFits;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("shell.search")}
      onClose={() => setPaletteOpen(false)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setPaletteOpen(false);
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none border-0 bg-transparent p-0 text-fg"
    >
      {/* Clicks beside the panel fall through to the dialog and close it. */}
      <div className="pointer-events-none flex h-full items-start justify-center md:px-4 md:pt-[11dvh]">
        <div
          ref={panelRef}
          onKeyDown={onKeyDown}
          className="animate-dialog-in pointer-events-auto flex h-full w-full flex-col overflow-hidden bg-card pt-[env(safe-area-inset-top)] md:h-auto md:max-h-[72dvh] md:w-[38rem] md:rounded-xl md:border md:border-line md:pt-0 md:shadow-dialog"
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-line pl-5 pr-2.5">
            <Search className="h-[18px] w-[18px] shrink-0 text-muted" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("shell.searchPlaceholder")}
              aria-label={t("shell.search")}
              className="h-14 w-full min-w-0 bg-transparent text-base text-fg outline-none placeholder:text-muted focus-visible:outline-none"
            />
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => setPaletteOpen(false)}
              className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg md:h-9 md:w-9"
            >
              <X className="h-[18px] w-[18px]" aria-hidden />
            </button>
          </div>

          <div data-glide className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5" aria-busy={search.isFetching}>
            {searching && search.isPending && (
              <div className="space-y-2.5 px-5 py-3">
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-6 w-1/2" />
                <Skeleton className="h-6 w-2/3" />
              </div>
            )}

            {results && results.tasks.length > 0 && (
              <Section title={t("nav.tasks")}>
                {results.tasks.map((task) => (
                  <Row key={task.id} icon={ListChecks} onClick={() => open("/tasks", task.id)}>{task.title}</Row>
                ))}
              </Section>
            )}
            {results && results.projects.length > 0 && (
              <Section title={t("nav.projects")}>
                {results.projects.map((p) => (
                  <Row key={p.id} icon={FolderKanban} onClick={() => go(`/projects/view?id=${p.id}`)}>{p.name}</Row>
                ))}
              </Section>
            )}
            {results && results.events.length > 0 && (
              <Section title={t("nav.calendar")}>
                {results.events.map((ev) => (
                  <Row key={`${ev.id}-${ev.startAt}`} icon={CalendarDays} onClick={() => open("/calendar", ev.id, ev.startAt)}>{ev.title}</Row>
                ))}
              </Section>
            )}
            {results && results.notes.length > 0 && (
              <Section title={t("nav.notes")}>
                {results.notes.map((n) => (
                  <Row key={n.id} icon={FileText} onClick={() => open("/notes", n.id)}>{n.title}</Row>
                ))}
              </Section>
            )}

            {pages.length > 0 && (
              <Section title={t("shell.goTo")}>
                {pages.map((item) => (
                  <Row key={item.href} icon={item.icon} onClick={() => go(item.href)}>{t(item.label)}</Row>
                ))}
              </Section>
            )}
            {(taskFits || creates.length > 0) && (
              <Section title={t("shell.create")}>
                {taskFits && (
                  <Row
                    icon={Plus}
                    onClick={() => {
                      setPaletteOpen(false);
                      setAddOpen(true);
                    }}
                  >
                    {t("add.title")}
                  </Row>
                )}
                {creates.map((item) => (
                  <Row key={item.href} icon={Plus} onClick={() => open(item.href, "new")}>{t(item.label)}</Row>
                ))}
              </Section>
            )}

            {showEmpty && <p className="px-5 py-8 text-center text-sm text-muted">{t("shell.searchEmpty")}</p>}
            {search.isError && (
              <p role="alert" className="px-5 py-6 text-center text-sm text-bad">
                {search.error.message}
              </p>
            )}
          </div>

          <p className="hidden shrink-0 border-t border-line px-5 py-3 text-[12.5px] text-muted md:block">{t("shell.searchHint")}</p>
        </div>
      </div>
    </dialog>
  );
}
