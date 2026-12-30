"use client";

import type { Page } from "@my-day/api-client";
import type { Note } from "@my-day/types";
import { Button, Textarea, buttonClass, cn } from "@my-day/ui";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ArrowUpRight, FolderKanban, ListChecks, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ChipSelect, type ChipOption } from "@/components/chip-select";
import { ConfirmDelete } from "@/components/form-actions";
import { TagPicker } from "@/components/tag-picker";
import { addDaysYmd } from "@/features/calendar/range";
import { useOpenTasks, useProjectOptions } from "@/features/tasks/queries";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDay, formatTime, zonedYmd } from "@/lib/time";
import { useUndoableDelete } from "@/lib/undoable-delete";
import { useNow } from "@/lib/use-now";
import { useMe } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { TITLE_MAX, changesOf, forgetNote, leaveNote, retryNote, saveNote, titleOf, useNoteDraft, type NoteValues } from "./drafts";

/** A note that is open. A new one has no `note` yet; `start` is what it begins with. */
export interface OpenNote {
  /** Note id, or the key of a new note. */
  noteKey: string;
  note: Note | null;
  start?: Partial<NoteValues>;
}

/** The day of a note: the clock today, "Yesterday", or the date, with the year when it is another one. */
export function useNoteDate(): (iso: string, inText?: boolean) => string {
  const { t, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const today = zonedYmd(useNow().toISOString(), tz);
  return (iso, inText = false) => {
    const day = zonedYmd(iso, tz);
    if (day === today) {
      const time = formatTime(iso, tz, dateLocale);
      return inText ? t("notes.atTime", { time }) : time;
    }
    if (day === addDaysYmd(today, -1)) return inText ? t("analytics.preset.yesterday").toLocaleLowerCase(dateLocale) : t("analytics.preset.yesterday");
    return formatDay(day, dateLocale, { day: "numeric", month: inText ? "long" : "short", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
  };
}

/** Title and text. There is no Save button: the line under the title says what is saved, and "Undo changes" goes back to the text as it was opened. */
export function NoteText({ noteKey, note, start, className }: OpenNote & { className?: string }) {
  const { t } = useI18n();
  const { values, state, change } = useNoteDraft(noteKey, note, start);
  const when = useNoteDate();
  const text = useRef<HTMLDivElement>(null);
  // A new note has nothing to go back to.
  const [opened] = useState(note && values);
  const changed = opened !== null && Object.keys(changesOf(values, opened)).length > 0;
  const toText = () => text.current?.querySelector("textarea")?.focus();
  // Both buttons go away when they are used, and with them the place of the keyboard.
  const keepPlace = (e: MouseEvent) => e.detail === 0 && toText();

  // A title that was already typed somewhere else is a note already.
  const begin = useRef(() => !note && start?.title && change({}));
  useEffect(() => {
    begin.current();
    return () => void leaveNote(noteKey);
  }, [noteKey]);

  return (
    <div className={cn("flex flex-col", className)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && void saveNote(noteKey)}>
      <Textarea
        grow
        rows={1}
        autoFocus={!note && !values.title}
        aria-label={t("notes.titleLabel")}
        placeholder={t("notes.titlePlaceholder")}
        maxLength={TITLE_MAX}
        value={values.title}
        onChange={(e) => change({ title: e.target.value.replace(/\s*\n\s*/g, " ") })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          toText();
        }}
        className="rounded-none border-0 bg-transparent p-0 text-[22px] font-semibold leading-[1.3] tracking-[-0.022em] focus-visible:outline-0 md:p-0 md:text-[26px]"
      />
      <div className="mb-3 mt-0.5 flex min-h-9 flex-wrap items-center gap-x-3 text-[13px] text-fg-2 md:mb-3.5">
        {state === "failed" ? (
          <p role="alert" className="flex items-center gap-2.5 font-medium text-bad">
            {t("notes.notSaved")}
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                retryNote(noteKey);
                keepPlace(e);
              }}
            >
              {t("common.retry")}
            </Button>
          </p>
        ) : (
          <p>{state !== "saved" ? t("notes.saving") : note ? t("notes.savedAt", { when: when(note.updatedAt, true) }) : t("notes.selfSaving")}</p>
        )}
        {changed && (
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              change(opened);
              keepPlace(e);
            }}
          >
            {t("notes.undoChanges")}
          </Button>
        )}
      </div>
      <div ref={text} className="flex flex-1 flex-col">
        <Textarea
          grow
          name="content"
          autoFocus={!note && values.title !== ""}
          aria-label={t("notes.contentLabel")}
          placeholder={t("notes.contentPlaceholder")}
          value={values.content}
          onChange={(e) => change({ content: e.target.value })}
          className="min-h-48 max-w-[60ch] flex-1 rounded-none border-0 bg-transparent p-0 leading-[1.7] focus-visible:outline-0 md:p-0 md:text-base md:leading-[1.7]"
        />
      </div>
    </div>
  );
}

/** The choices, and the linked one when it is not among them: a finished task, or a project far down the list. */
function useChoices<T extends { id: string }>(name: "projects" | "tasks", id: string, list: UseQueryResult<Page<T>>, get: (id: string) => Promise<T>, label: (item: T) => string): ChipOption[] {
  const items = list.data?.items ?? [];
  const missing = id !== "" && !list.isPending && !items.some((item) => item.id === id);
  const linked = useQuery({ queryKey: [name, "detail", id], queryFn: () => get(id), enabled: missing, retry: false }).data;
  return [...items, ...(missing && linked ? [linked] : [])].map((item) => ({ value: item.id, label: label(item) }));
}

const nameOf = (choices: ChipOption[], id: string) => choices.find((choice) => choice.value === id)?.label ?? "…";

/** What a note belongs to: tags, a project, a task. */
export function NoteLinks({ noteKey, note, start, onDeleted, className }: OpenNote & { onDeleted: () => void; className?: string }) {
  const { t } = useI18n();
  const { values, change } = useNoteDraft(noteKey, note, start);
  const undoableDelete = useUndoableDelete();
  const router = useRouter();
  const ask = useUi((s) => s.ask);

  const { projectId, taskId } = values;
  const projects = useChoices("projects", projectId, useProjectOptions(), api.projects.get, (project) => project.name);
  const tasks = useChoices("tasks", taskId, useOpenTasks(), api.tasks.get, (task) => task.title);
  const open = cn(buttonClass({ variant: "ghost", size: "icon" }), "max-md:w-10");

  return (
    <div className={cn("grid content-start gap-4", className)}>
      <TagPicker value={values.tagIds} onChange={(tagIds) => change({ tagIds })} />
      <LinkField label={t("notes.linkedProject")} icon={FolderKanban} value={projectId} none={t("tasks.noProject")} choices={projects} onChange={(id) => change({ projectId: id })}>
        <Link href={`/projects/view?id=${encodeURIComponent(projectId)}`} aria-label={t("notes.openProject", { name: nameOf(projects, projectId) })} className={open}>
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </Link>
      </LinkField>
      <LinkField label={t("notes.linkedTask")} icon={ListChecks} value={taskId} none={t("dashboard.timeNoTask")} choices={tasks} onChange={(id) => change({ taskId: id })}>
        <button
          type="button"
          aria-label={t("tasks.open", { title: nameOf(tasks, taskId) })}
          className={open}
          onClick={() => {
            ask({ href: "/tasks", open: taskId });
            router.push("/tasks");
          }}
        >
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </button>
      </LinkField>
      {note && (
        <div className="flex md:-ml-3">
          <ConfirmDelete
            ask={t("notes.deleteAsk")}
            onDelete={() => {
              void saveNote(noteKey);
              undoableDelete({
                id: note.id,
                message: t("notes.deleted"),
                failed: t("notes.deleteFailed"),
                remove: () => api.notes.remove(note.id).then(() => forgetNote(note.id)),
                refresh: [["notes"]],
              });
              onDeleted();
            }}
          />
        </div>
      )}
    </div>
  );
}

function LinkField({
  label,
  icon,
  value,
  none,
  choices,
  onChange,
  children,
}: {
  label: string;
  icon: LucideIcon;
  value: string;
  none: string;
  choices: ChipOption[];
  onChange: (value: string) => void;
  /** Goes to what is linked. */
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p aria-hidden className="mb-1.5 text-[13px] text-fg-2 md:text-[12.5px]">
        {label}
      </p>
      <div className="flex items-center gap-1">
        <ChipSelect
          label={label}
          icon={icon}
          value={value}
          onChange={onChange}
          // Until the names are loaded a linked item shows dots instead of "none".
          options={[{ value: "", label: none }, ...(value && !choices.some((c) => c.value === value) ? [{ value, label: "…" }] : []), ...choices]}
          className={cn("min-w-0 flex-1 rounded-[14px] border border-line bg-card px-3 font-normal md:h-10 md:px-3 md:text-sm", !value && "text-fg-2")}
        />
        {value && children}
      </div>
    </div>
  );
}

/** For the row in the list: the text after the title, in one line. */
export function snippetOf(note: Pick<Note, "title" | "content">): string {
  const text = note.content.trim();
  const rest = titleOf({ title: "", content: text }) === note.title ? text.slice(note.title.length) : text;
  return rest.trim().replace(/\s+/g, " ").slice(0, 160);
}
