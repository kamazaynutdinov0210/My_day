"use client";

import { Badge, Button, Card, CardContent, Input, Skeleton, StateMessage, Textarea, cn, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, NotebookPen, Plus, Tag, Trash2, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const CHIP =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors";

export default function NotesPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [filterTagIds, setFilterTagIds] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const notes = useQuery({
    queryKey: ["notes", filterTagIds],
    queryFn: () =>
      api.notes.list({
        page: 1,
        pageSize: 50,
        tagIds: filterTagIds.length ? filterTagIds : undefined,
      }),
  });
  const tags = useQuery({ queryKey: ["tags"], queryFn: () => api.tags.list() });

  const tagById = useMemo(() => new Map((tags.data ?? []).map((t) => [t.id, t])), [tags.data]);

  const createMut = useMutation({
    mutationFn: () =>
      api.notes.create({ title: title.trim(), content: content.trim() || "", tagIds: tagIds.length ? tagIds : undefined }),
    onSuccess: () => {
      setTitle("");
      setContent("");
      setTagIds([]);
      toast(t("notes.saved"));
      void qc.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (e) => toast(t("notes.saveFailed"), { tone: "error", description: e.message }),
  });

  const createTagMut = useMutation({
    mutationFn: (name: string) => api.tags.create({ name }),
    onSuccess: (tag) => {
      setNewTag("");
      setTagIds((prev) => [...prev, tag.id]);
      toast(t("notes.tagAdded"));
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
    onError: (e) => toast(t("notes.tagAddFailed"), { tone: "error", description: e.message }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.notes.remove(id),
    onSuccess: () => {
      setConfirmingId(null);
      toast(t("notes.deleted"));
      void qc.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (e) => toast(t("notes.deleteFailed"), { tone: "error", description: e.message }),
  });

  const toggleTag = (id: string) =>
    setTagIds((prev) => (prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id]));

  const toggleFilterTag = (id: string) =>
    setFilterTagIds((prev) => (prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id]));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim()) createMut.mutate();
  };

  const items = notes.data?.items ?? [];
  const allTags = tags.data ?? [];

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.notes")}</h1>
        <p className="mt-1 text-sm text-muted">{t("notes.subtitle")}</p>
      </header>

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("notes.titleLabel")}</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("notes.titlePlaceholder")} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">
                {t("notes.contentLabel")} <span className="font-normal">{t("common.optional")}</span>
              </span>
              <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder={t("notes.contentPlaceholder")} />
            </label>

            <fieldset>
              <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-muted">
                <Tag className="h-3.5 w-3.5" aria-hidden /> {t("notes.tagsLabel")}
              </legend>
              <div className="flex flex-wrap items-center gap-1.5">
                {allTags.map((tag) => {
                  const active = tagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleTag(tag.id)}
                      className={cn(
                        CHIP,
                        active
                          ? "border-accent-strong bg-accent/15 text-accent-strong"
                          : "border-line text-muted hover:border-accent-strong hover:text-accent-strong",
                      )}
                    >
                      {tag.color && (
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                      )}
                      {tag.name}
                      {active && <Check className="h-3 w-3" aria-hidden />}
                    </button>
                  );
                })}
                <span className="inline-flex items-center gap-1">
                  <Input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newTag.trim() && !createTagMut.isPending) {
                        e.preventDefault();
                        createTagMut.mutate(newTag.trim());
                      }
                    }}
                    placeholder={t("notes.newTagPlaceholder")}
                    aria-label={t("notes.newTagAria")}
                    maxLength={40}
                    className="h-7 w-28 rounded-full px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => createTagMut.mutate(newTag.trim())}
                    disabled={!newTag.trim() || createTagMut.isPending}
                    className="inline-flex min-h-6 cursor-pointer items-center text-xs font-medium text-muted transition-colors hover:text-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {createTagMut.isPending ? t("notes.addingTag") : t("notes.addTag")}
                  </button>
                </span>
              </div>
              {allTags.length === 0 && (
                <p className="mt-1.5 text-xs text-muted">{t("notes.noTagsHint")}</p>
              )}
            </fieldset>

            <div>
              <Button type="submit" disabled={!title.trim() || createMut.isPending}>
                <Plus className="h-4 w-4" aria-hidden />
                {createMut.isPending ? t("notes.saving") : t("notes.saveNote")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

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
                  CHIP,
                  active
                    ? "border-accent-strong bg-btn text-btn-fg"
                    : "border-line text-muted hover:border-accent-strong hover:text-accent-strong",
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
          title={filterTagIds.length > 0 ? t("notes.emptyFilteredTitle") : t("notes.emptyTitle")}
          hint={filterTagIds.length > 0 ? t("notes.emptyFilteredHint") : t("notes.emptyHint")}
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
                    {new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(n.updatedAt))}
                  </time>
                </div>
                {confirmingId === n.id ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-xs">
                    <span className="text-bad">{t("notes.deleteAsk")}</span>
                    <Button variant="destructive" size="sm" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate(n.id)}>
                      {t("common.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                      {t("common.cancel")}
                    </Button>
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted hover:text-bad"
                    aria-label={t("notes.deleteAria", { title: n.title })}
                    onClick={() => setConfirmingId(n.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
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
    </div>
  );
}
