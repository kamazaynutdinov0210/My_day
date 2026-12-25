"use client";

import type { Note } from "@my-day/types";
import { Badge, Button, Card, CardContent, Skeleton, StateMessage, cn, fieldClass } from "@my-day/ui";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { NotebookPen, Pencil, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { TAG_CHIP, useTags } from "@/components/tag-picker";
import { NoteForm } from "@/features/notes/note-form";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { useDeletedIds, useUndoableDelete } from "@/lib/undoable-delete";
import { useDebounced } from "@/lib/use-debounced";

export default function NotesPage() {
  const { t, dateLocale } = useI18n();
  const [filterTagIds, setFilterTagIds] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput).trim();
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Note | null>(null);
  const deletedIds = useDeletedIds();
  const undoableDelete = useUndoableDelete();

  const notes = useInfiniteQuery({
    queryKey: ["notes", "list", { tagIds: filterTagIds, search }],
    queryFn: ({ pageParam }) =>
      api.notes.list({
        page: pageParam,
        pageSize: 50,
        tagIds: filterTagIds.length ? filterTagIds : undefined,
        search: search || undefined,
      }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) => (pagination.page < pagination.totalPages ? pagination.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
  const tags = useTags();

  const tagById = useMemo(() => new Map((tags.data ?? []).map((t) => [t.id, t])), [tags.data]);

  const removeNote = (note: Note) => {
    setConfirmingId(null);
    undoableDelete({
      id: note.id,
      message: t("notes.deleted"),
      failed: t("notes.deleteFailed"),
      remove: () => api.notes.remove(note.id),
      refresh: [["notes"]],
    });
  };

  const toggleFilterTag = (id: string) =>
    setFilterTagIds((prev) => (prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id]));

  // Pages shift when a note is edited meanwhile, so the same note can arrive twice.
  const items = [...new Map((notes.data?.pages ?? []).flatMap((p) => p.items).map((n) => [n.id, n])).values()].filter(
    (n) => !deletedIds.has(n.id),
  );
  const allTags = tags.data ?? [];

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.notes")}</h1>
        <p className="mt-1 text-sm text-muted">{t("notes.subtitle")}</p>
      </header>

      <Card>
        <CardContent className="pt-5">
          <NoteForm />
        </CardContent>
      </Card>

      <input
        type="search"
        aria-label={t("notes.searchLabel")}
        placeholder={t("notes.searchPlaceholder")}
        value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)}
        maxLength={200}
        className={cn(fieldClass, "sm:max-w-xs")}
      />

      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("notes.filterAria")}>
          <span className="text-xs font-medium text-muted">{t("notes.filterText")}</span>
          {allTags.map((tag) => {
            const active = filterTagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleFilterTag(tag.id)}
                className={cn(
                  TAG_CHIP,
                  active
                    ? "border-accent-strong bg-btn text-btn-fg"
                    : "border-control text-muted hover:border-accent-strong hover:text-accent-strong",
                )}
              >
                {tag.color && (
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                )}
                {tag.name}
                {active && <X className="h-3 w-3" aria-hidden />}
              </button>
            );
          })}
          {filterTagIds.length > 0 && (
            <button
              type="button"
              onClick={() => setFilterTagIds([])}
              className="cursor-pointer text-xs text-muted underline-offset-2 transition-colors hover:text-accent-strong hover:underline"
            >
              {t("notes.clear")}
            </button>
          )}
        </div>
      )}

      {notes.isPending && (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24 w-2/3" />
        </div>
      )}

      {notes.isError && (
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
      )}

      {!notes.isPending && !notes.isError && items.length === 0 && (
        <StateMessage
          icon={<NotebookPen className="h-5 w-5" aria-hidden />}
          align="center"
          title={search ? t("notes.notFoundTitle") : filterTagIds.length > 0 ? t("notes.emptyFilteredTitle") : t("notes.emptyTitle")}
          hint={search ? t("notes.notFoundHint") : filterTagIds.length > 0 ? t("notes.emptyFilteredHint") : t("notes.emptyHint")}
        />
      )}

      <div className="space-y-3">
        {items.map((n) => (
          <Card key={n.id}>
            <CardContent className="pt-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-medium break-words">{n.title}</h2>
                  <time dateTime={n.updatedAt} className="text-xs text-muted">
                    {t("notes.updatedPrefix")}{" "}
                    {formatDate(n.updatedAt, dateLocale, { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </div>
                {confirmingId === n.id ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-xs">
                    <span className="text-bad">{t("notes.deleteAsk")}</span>
                    <Button variant="destructive" size="sm" onClick={() => removeNote(n)}>
                      {t("common.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                      {t("common.cancel")}
                    </Button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted hover:text-fg"
                    aria-label={t("notes.editAria", { title: n.title })}
                    onClick={() => setEditing(n)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted hover:text-bad"
                    aria-label={t("notes.deleteAria", { title: n.title })}
                    onClick={() => setConfirmingId(n.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                  </span>
                )}
              </div>
              {n.content && <p className="mt-2 text-sm whitespace-pre-wrap text-muted">{n.content}</p>}
              {n.tagIds.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {n.tagIds.map((id) => {
                    const tag = tagById.get(id);
                    if (!tag) return null;
                    return (
                      <Badge key={id} tone="outline">
                        {tag.color && (
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                        )}
                        {tag.name}
                      </Badge>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {notes.hasNextPage && (
        <Button variant="outline" className="self-center" disabled={notes.isFetchingNextPage} onClick={() => notes.fetchNextPage()}>
          {t("common.loadMore")}
        </Button>
      )}

      <EditDialog target={editing} onClose={() => setEditing(null)} title={t("notes.edit")}>
        {(note, form) => (
          <NoteForm note={note} onSaved={form.close} onCancel={form.cancel} onDirtyChange={form.onDirtyChange} />
        )}
      </EditDialog>
    </div>
  );
}
