"use client";

import { Button } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";

export default function NotesPage() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [filterTagIds, setFilterTagIds] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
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
      void qc.invalidateQueries({ queryKey: ["notes"] });
    },
  });

  const createTagMut = useMutation({
    mutationFn: (name: string) => api.tags.create({ name }),
    onSuccess: (tag) => {
      setNewTag("");
      setTagIds((prev) => [...prev, tag.id]);
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.notes.remove(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notes"] }),
  });

  const toggleTag = (id: string) =>
    setTagIds((prev) => (prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id]));

  const toggleFilterTag = (id: string) =>
    setFilterTagIds((prev) => (prev.includes(id) ? prev.filter((tagId) => tagId !== id) : [...prev, id]));

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-4xl">
      <h1 className="text-2xl font-semibold text-fg">Notes</h1>

      <div className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title…"
          className="h-9 w-full rounded-lg border border-line bg-raised/40 px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={4}
          placeholder="Content…"
          className="w-full rounded-lg border border-line bg-raised/40 px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(tags.data ?? []).map((tag) => {
            const active = tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-line text-muted hover:border-accent hover:text-accent"
                }`}
              >
                {tag.color && (
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                )}
                {tag.name}
              </button>
            );
          })}
          <input
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newTag.trim() && !createTagMut.isPending) {
                e.preventDefault();
                createTagMut.mutate(newTag.trim());
              }
            }}
            placeholder="New tag…"
            maxLength={40}
            className="h-7 w-28 rounded-full border border-line bg-raised/40 px-2.5 text-xs text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <button
            type="button"
            onClick={() => createTagMut.mutate(newTag.trim())}
            disabled={!newTag.trim() || createTagMut.isPending}
            className="text-xs text-muted hover:text-accent disabled:opacity-50"
          >
            {createTagMut.isPending ? "Adding…" : "+ Add tag"}
          </button>
        </div>
        {createTagMut.error && <p className="text-xs text-bad">{createTagMut.error.message}</p>}
        <Button onClick={() => createMut.mutate()} disabled={!title.trim() || createMut.isPending} className="h-9">
          {createMut.isPending ? "Saving…" : "Save note"}
        </Button>
      </div>

      {(tags.data ?? []).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">Filter · any tag</span>
          {(tags.data ?? []).map((tag) => {
            const active = filterTagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleFilterTag(tag.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-line text-muted hover:border-accent hover:text-accent"
                }`}
              >
                {tag.name}
              </button>
            );
          })}
          {filterTagIds.length > 0 && (
            <button
              type="button"
              onClick={() => setFilterTagIds([])}
              className="text-xs text-muted underline-offset-2 hover:text-accent hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {notes.isPending && <p className="text-muted text-sm">Loading…</p>}

      {!notes.isPending && (notes.data?.items ?? []).length === 0 && (
        <p className="text-muted text-sm">
          {filterTagIds.length > 0 ? "No notes with the selected tags." : "No notes yet."}
        </p>
      )}

      <div className="space-y-3">
        {(notes.data?.items ?? []).map((n) => (
          <div key={n.id} className="rounded-xl border border-line/50 bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-medium text-fg">{n.title}</h2>
              <button type="button" onClick={() => deleteMut.mutate(n.id)} className="text-xs text-muted hover:text-bad">
                Delete
              </button>
            </div>
            {n.content && <p className="mt-2 text-sm text-muted whitespace-pre-wrap">{n.content}</p>}
            {n.tagIds.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {n.tagIds.map((id) => {
                  const tag = tagById.get(id);
                  if (!tag) return null;
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line/60 px-2 py-0.5 text-[11px] text-muted"
                    >
                      {tag.color && (
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
                      )}
                      {tag.name}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
