"use client";

import type { Note } from "@my-day/types";
import { Button, Card, Skeleton, StateMessage, cn } from "@my-day/ui";
import { NotebookPen } from "lucide-react";
import { useRef, useState, type MouseEvent } from "react";
import { AddButton } from "@/components/add-button";
import { EditDialog } from "@/components/edit-dialog";
import { pageTitleClass } from "@/components/page-head";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { SearchField } from "@/components/search-field";
import { TAG_CHIP, TAG_CHIP_OFF, useTags } from "@/components/tag-picker";
import { useI18n } from "@/lib/i18n";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useDebounced } from "@/lib/use-debounced";
import { useMedia } from "@/lib/use-media";
import { useRequest } from "@/lib/use-request";
import { newNoteKey, noteIdOf, unsavedNew, useDrafts, type NoteValues } from "./drafts";
import { NoteLinks, NoteText, snippetOf, useNoteDate, type OpenNote } from "./note-editor";
import { useNote, useNotes } from "./queries";

interface Target {
  /** Note id, or the key of a new note. */
  key: string;
  start?: Partial<NoteValues>;
}

export function NotesPage() {
  const { t } = useI18n();
  const phone = useMedia("(max-width: 767px)");
  const when = useNoteDate();
  const tags = useTags().data ?? [];
  const deleted = useDeletedIds();

  const [tagIds, setTagIds] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput).trim();
  const filtered = Boolean(search || tagIds.length);
  const notes = useNotes({ tagIds, search });
  // Pages shift when a note is edited meanwhile, so the same note can arrive twice.
  const items = [...new Map((notes.data?.pages ?? []).flatMap((page) => page.items).map((n) => [n.id, n])).values()].filter((n) => !deleted.has(n.id));

  // Next to the list there is always a note open, the first one until another is picked. On a phone it comes up as a sheet.
  const [picked, setPicked] = useState<Target | null>(null);
  const ids = useDrafts((s) => s.ids);
  const pickedId = picked && noteIdOf(picked.key, ids);
  const target = picked && !(pickedId && deleted.has(pickedId)) ? picked : phone || !items[0] ? null : { key: items[0].id };
  const id = target && noteIdOf(target.key, ids);
  const listed = items.find((n) => n.id === id);
  const other = useNote(id, !listed && notes.data !== undefined);
  // While it leaves the list (another filter), the text stays where it is.
  const [last, setLast] = useState<Note | null>(null);
  if (listed && listed !== last) setLast(listed);
  const note = listed ?? other.data ?? (last?.id === id ? last : null);
  const open: OpenNote | null = target && (note || id === null) ? { noteKey: target.key, note, start: target.start } : null;

  const write = (start?: Partial<NoteValues>) => setPicked({ key: (start?.title ? undefined : unsavedNew()) ?? newNoteKey(), start: { tagIds, ...start } });
  useRequest("/notes", ({ open: wanted, title }) => (wanted === "new" ? write(title ? { title } : undefined) : setPicked({ key: wanted })));

  const root = useRef<HTMLDivElement>(null);
  const onOpen = (n: Note, e: MouseEvent) => {
    setPicked({ key: n.id });
    // Opened with the keyboard: go on there. After a click the pointer is what matters, so the focus stays.
    if (!phone && e.detail === 0) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("textarea[name=content]")?.focus());
  };

  const resetFilters = () => {
    setSearchInput("");
    setTagIds([]);
  };
  // A list that loads again must not put another note under the hands of the person who is writing in this one.
  const pin = () => !picked && target && setPicked(target);

  const empty = notes.data !== undefined && items.length === 0;
  const failed = notes.isError && (
    <StateMessage
      tone="error"
      title={t("notes.loadFailed")}
      hint={notes.error.message}
      action={
        <Button variant="outline" size="sm" onClick={() => notes.refetch()}>
          {t("common.retry")}
        </Button>
      }
    />
  );
  const invite = (
    <StateMessage
      align="center"
      icon={<NotebookPen className="h-5 w-5" aria-hidden />}
      title={t("notes.emptyTitle")}
      hint={t("notes.emptyHint")}
      action={
        <Button size="sm" onClick={() => write()}>
          {t("notes.new")}
        </Button>
      }
    />
  );

  const list = (
    <>
      {notes.isPending && <RowsSkeleton />}
      {(phone || open) && failed}
      {empty && filtered && (
        <StateMessage
          title={t(search ? "notes.notFoundTitle" : "notes.emptyFilteredTitle")}
          hint={t(search ? "notes.notFoundHint" : "notes.emptyFilteredHint")}
          action={
            <Button variant="outline" size="sm" onClick={resetFilters}>
              {t("tasks.resetFilters")}
            </Button>
          }
        />
      )}
      {empty && !filtered && phone && invite}
      <ul data-flow data-glide data-pick className={cn("transition-opacity duration-200", notes.isPlaceholderData && "opacity-60")}>
        {items.map((n) => {
          const on = !phone && n.id === id;
          return (
            <li key={n.id} data-row data-on={on || undefined} className="rounded-md max-md:-mx-2">
              <button
                type="button"
                aria-current={on || undefined}
                onClick={(e) => onOpen(n, e)}
                className="block w-full cursor-pointer rounded-[inherit] px-2 py-2.5 text-left text-[15px] focus-visible:-outline-offset-2 md:px-3.5 md:py-3 md:text-sm"
              >
                <span className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate font-semibold">{n.title}</span>
                  <time dateTime={n.updatedAt} className={cn("shrink-0 text-[13px] font-normal md:text-xs", !on && "text-fg-2")}>
                    {when(n.updatedAt)}
                  </time>
                </span>
                <span className={cn("mt-0.5 block truncate text-sm md:text-[13px]", !on && "text-fg-2")}>{snippetOf(n) || " "}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {notes.hasNextPage && (
        <Button variant="outline" size="sm" className="mx-auto my-3 flex" disabled={notes.isFetchingNextPage} onClick={() => notes.fetchNextPage()}>
          {t("common.loadMore")}
        </Button>
      )}
    </>
  );

  return (
    <div ref={root} className="md:grid md:grid-cols-[250px_minmax(0,1fr)] md:content-start md:gap-4 min-[1180px]:grid-cols-[300px_minmax(0,1fr)_230px]">
      <div className="flex min-w-0 flex-col md:sticky md:top-16 md:row-span-2 md:h-[calc(100dvh-92px)] md:self-start min-[1180px]:row-span-1">
        <div data-rise className="mb-3 flex min-h-11 items-center justify-between gap-2.5 md:mb-4 md:min-h-10">
          <h1 className={pageTitleClass}>{t("nav.notes")}</h1>
          <AddButton label={t("add.note")} onClick={() => write()} />
        </div>
        <div data-rise>
          <SearchField label={t("notes.searchLabel")} placeholder={t("notes.searchLabel")} maxLength={200} value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </div>
        {tags.length > 0 && (
          <div data-rise role="group" aria-label={t("notes.filterAria")} className="my-3 flex flex-wrap gap-1.5">
            {[{ id: "", name: t("tasks.tab.all") }, ...tags].map((tag) => {
              const on = tag.id ? tagIds.includes(tag.id) : tagIds.length === 0;
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTagIds(!tag.id ? [] : on ? tagIds.filter((x) => x !== tag.id) : [...tagIds, tag.id])}
                  className={cn(TAG_CHIP, on ? "bg-btn text-btn-fg" : TAG_CHIP_OFF)}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
        {phone ? (
          <Card aria-label={t("nav.notes")} className={cn("py-2", tags.length === 0 && "mt-3")}>
            {list}
          </Card>
        ) : (
          <div className={cn("-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1", tags.length === 0 && "mt-3")}>{list}</div>
        )}
      </div>

      {!phone && (
        <>
          <Card
            aria-label={t("add.note")}
            onFocus={pin}
            className="flex min-h-[calc(100dvh-20rem)] flex-col transition-colors duration-200 focus-within:border-control md:px-8 md:py-7 min-[1180px]:min-h-[calc(100dvh-92px)] min-[1180px]:px-12 min-[1180px]:py-9"
          >
            {open ? (
              <NoteText key={open.noteKey} {...open} className="flex-1" />
            ) : other.isError ? (
              <StateMessage tone="error" title={t("notes.openFailed")} hint={other.error.message} />
            ) : failed ? (
              failed
            ) : notes.isPending || target ? (
              <div aria-busy="true" className="space-y-4">
                <Skeleton className="h-8 w-1/2" />
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-28 max-w-[60ch]" />
              </div>
            ) : empty && !filtered ? (
              <div className="my-auto">{invite}</div>
            ) : (
              <NotebookPen className="m-auto h-7 w-7 text-control" aria-hidden />
            )}
          </Card>
          {open && (
            <aside aria-label={t("notes.details")} onFocus={pin} className="md:col-start-2 min-[1180px]:sticky min-[1180px]:top-16 min-[1180px]:col-start-3 min-[1180px]:row-start-1 min-[1180px]:self-start min-[1180px]:pt-14">
              <div key={open.noteKey} data-rise>
                <NoteLinks {...open} onDeleted={() => setPicked(null)} className="md:max-[1179px]:grid-cols-2 md:max-[1179px]:[&>fieldset]:col-span-2" />
              </div>
            </aside>
          )}
        </>
      )}

      <NoteSheet open={phone && picked ? picked : null} note={open} error={other.error} onClose={() => setPicked(null)} />
    </div>
  );
}

/** Phones: the note in a sheet. It saves itself there too, so "Done" only closes. */
function NoteSheet({ open, note, error, onClose }: { open: Target | null; note: OpenNote | null; error: Error | null; onClose: () => void }) {
  const { t } = useI18n();
  // The sheet keeps its text while it slides away.
  const [shown, setShown] = useState(note);
  if (open && note && note !== shown && (note.noteKey !== shown?.noteKey || note.note !== shown.note)) setShown(note);
  return (
    <EditDialog target={open} onClose={onClose} title={({ key }) => t(key.startsWith("new-") ? "notes.new" : "notes.edit")}>
      {({ key }) =>
        shown?.noteKey === key ? (
          <div className="flex flex-col gap-5">
            <NoteText {...shown} />
            <NoteLinks {...shown} onDeleted={onClose} />
            <div className="sheet-foot">
              <Button size="lg" className="w-full" onClick={onClose}>
                {t("common.done")}
              </Button>
            </div>
          </div>
        ) : error ? (
          <StateMessage tone="error" title={t("notes.openFailed")} hint={error.message} />
        ) : (
          <RowsSkeleton />
        )
      }
    </EditDialog>
  );
}
