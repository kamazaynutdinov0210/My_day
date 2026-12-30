"use client";

import { Input, cn, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** A tag that can be switched on and off. The colours come with the state: soft in a form, bright in a filter. */
export const TAG_CHIP =
  "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors duration-200 md:min-h-7 md:px-2.5 md:text-[12.5px] " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong";
export const TAG_CHIP_OFF = "bg-elevated text-fg-2 hover:bg-hover hover:text-fg";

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
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] text-fg-2 md:text-[12.5px]">{t("notes.tagsLabel")}</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {allTags.map((tag) => {
          const active = value.includes(tag.id);
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(active ? value.filter((id) => id !== tag.id) : [...value, tag.id])}
              className={cn(TAG_CHIP, active ? "bg-accent/15 text-accent-strong" : TAG_CHIP_OFF)}
            >
              {active ? (
                <Check className="h-3 w-3" strokeWidth={2.6} aria-hidden />
              ) : (
                tag.color && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden />
              )}
              {tag.name}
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
            className="h-10 w-36 rounded-full px-3.5 md:h-7 md:w-28 md:px-2.5 md:text-[12.5px]"
          />
          {newTag.trim() !== "" && (
            <button type="button" onClick={add} disabled={createTag.isPending} className={cn(TAG_CHIP, "bg-btn px-2.5 text-btn-fg disabled:opacity-50 md:px-2")} aria-label={t("notes.addTag")}>
              <Plus className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden />
            </button>
          )}
        </span>
      </div>
      {tags.data && allTags.length === 0 && <p className="mt-1.5 text-[13px] text-muted md:text-xs">{t("notes.noTagsHint")}</p>}
    </fieldset>
  );
}
