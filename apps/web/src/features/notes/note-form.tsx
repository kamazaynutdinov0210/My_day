"use client";

import type { Note } from "@my-day/types";
import { Button, Input, Textarea, useToast } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { TagPicker } from "@/components/tag-picker";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Creates a note, or edits `note` when it is given. */
export function NoteForm({
  note,
  onSaved,
  onCancel,
  onDirtyChange,
}: {
  note?: Note;
  onSaved?: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const [title, setTitle] = useState(note?.title ?? "");
  const [content, setContent] = useState(note?.content ?? "");
  const [tagIds, setTagIds] = useState<string[]>(note?.tagIds ?? []);
  const tagsChanged = [...tagIds].sort().join() !== [...(note?.tagIds ?? [])].sort().join();
  const dirty = title !== (note?.title ?? "") || content !== (note?.content ?? "") || tagsChanged;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const save = useMutation({
    mutationFn: () =>
      note
        ? // Edited text is stored exactly as typed; only a new note is trimmed.
          api.notes.update(note.id, { title: title.trim(), content, ...(tagsChanged ? { tagIds } : {}) })
        : api.notes.create({ title: title.trim(), content: content.trim(), tagIds: tagIds.length ? tagIds : undefined }),
    onSuccess: () => {
      toast(t("notes.saved"));
      void qc.invalidateQueries({ queryKey: ["notes"] });
      if (!note) {
        setTitle("");
        setContent("");
        setTagIds([]);
      }
      onSaved?.();
    },
    onError: (e) => toast(t("notes.saveFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim()) save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">{t("notes.titleLabel")}</span>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("notes.titlePlaceholder")}
          maxLength={200}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">
          {t("notes.contentLabel")} <span className="font-normal">{t("common.optional")}</span>
        </span>
        <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={note ? 10 : 4} placeholder={t("notes.contentPlaceholder")} />
      </label>
      <TagPicker value={tagIds} onChange={setTagIds} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!title.trim() || save.isPending}>
          {!note && <Plus className="h-4 w-4" aria-hidden />}
          {save.isPending ? t("notes.saving") : note ? t("common.save") : t("notes.saveNote")}
        </Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>{t("common.cancel")}</Button>}
      </div>
    </form>
  );
}
