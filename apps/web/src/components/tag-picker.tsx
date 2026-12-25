"use client";

import { Input, cn, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Tag } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export const TAG_CHIP =
  "inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong";

export const useTags = () => useQuery({ queryKey: ["tags"], queryFn: () => api.tags.list() });

/** Choose existing tags or add a new one. */
export function TagPicker({ value, onChange }: { value: string[]; onChange: (tagIds: string[]) => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const tags = useTags();
  const [newTag, setNewTag] = useState("");
  const allTags = tags.data ?? [];

  const createTag = useMutation({
    mutationFn: (name: string) => api.tags.create({ name }),
    onSuccess: (tag) => {
      setNewTag("");
      onChange([...value, tag.id]);
      toast(t("notes.tagAdded"));
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
    onError: (e) => toast(t("notes.tagAddFailed"), { tone: "error", description: e.message }),
  });
  const add = () => {
    if (newTag.trim() && !createTag.isPending) createTag.mutate(newTag.trim());
  };

  return (
    <fieldset>
      <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-muted">
        <Tag className="h-3.5 w-3.5" aria-hidden /> {t("notes.tagsLabel")}
      </legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {allTags.map((tag) => {
          const active = value.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? value.filter((id) => id !== tag.id) : [...value, tag.id])}
              className={cn(
                TAG_CHIP,
                active
                  ? "border-accent-strong bg-accent/15 text-accent-strong"
                  : "border-control text-muted hover:border-accent-strong hover:text-accent-strong",
              )}
            >
              {tag.color && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />}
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
              if (e.key !== "Enter" || !newTag.trim()) return;
              e.preventDefault();
              add();
            }}
            placeholder={t("notes.newTagPlaceholder")}
            aria-label={t("notes.newTagAria")}
            maxLength={40}
            className="h-7 w-28 rounded-full px-2.5 text-xs"
          />
          <button
            type="button"
            onClick={add}
            disabled={!newTag.trim() || createTag.isPending}
            className="inline-flex min-h-6 cursor-pointer items-center text-xs font-medium text-muted transition-colors hover:text-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {createTag.isPending ? t("notes.addingTag") : t("notes.addTag")}
          </button>
        </span>
      </div>
      {tags.data && allTags.length === 0 && <p className="mt-1.5 text-xs text-muted">{t("notes.noTagsHint")}</p>}
    </fieldset>
  );
}
