"use client";

import type { TaskPriority } from "@my-day/types";
import { Button, Input, useToast } from "@my-day/ui";
import { CalendarDays, Flag, FolderKanban, Tag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PRIORITY_KEY, PRIORITY_OPTIONS } from "@/features/tasks/labels";
import { useCreateTask, useProjectOptions } from "@/features/tasks/queries";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, endOfZonedDay, zonedDayRange, zonedYmd } from "@/lib/time";
import { useMe } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { ChipSelect } from "./chip-select";
import { EditDialog } from "./edit-dialog";
import { useTags } from "./tag-picker";

/** Things that are not a task are written on their own page. */
export const OTHER_NEW: { href: string; label: MessageKey }[] = [
  { href: "/calendar", label: "add.event" },
  { href: "/notes", label: "add.note" },
  { href: "/reminders", label: "add.reminder" },
  { href: "/habits", label: "add.habit" },
];

const NEW = {};

/** The "+" of the phone's bar and of My Day: write a task down without leaving the page. */
export function AddDialog() {
  const { t } = useI18n();
  const open = useUi((s) => s.addOpen);
  const setOpen = useUi((s) => s.setAddOpen);
  return (
    <EditDialog target={open ? NEW : null} onClose={() => setOpen(false)} title={t("add.title")}>
      {(_, form) => <AddForm close={form.close} onDirtyChange={form.onDirtyChange} />}
    </EditDialog>
  );
}

function AddForm({ close, onDirtyChange }: { close: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const router = useRouter();
  const ask = useUi((s) => s.ask);
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const projects = useProjectOptions();
  const tags = useTags();
  const create = useCreateTask();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("today");
  const [priority, setPriority] = useState<string>("MEDIUM");
  const [projectId, setProjectId] = useState("");
  const [tagId, setTagId] = useState("");
  const text = title.trim();

  useEffect(() => onDirtyChange(text !== ""), [text, onDirtyChange]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text || create.isPending) return;
    // `to` of today is the first moment of tomorrow.
    const { from, to } = zonedDayRange(tz);
    create.mutate(
      {
        title: text,
        priority: priority as TaskPriority,
        ...(due === "none" ? {} : { dueDate: endOfZonedDay(zonedYmd(due === "today" ? from : to, tz), tz) }),
        ...(projectId ? { projectId } : {}),
        ...(tagId ? { tagIds: [tagId] } : {}),
      },
      {
        onSuccess: () => {
          toast(t("add.created"));
          close();
        },
        onError: (error) => toast(t("add.failed"), { tone: "error", description: error.message }),
      },
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("add.placeholder")}
        aria-label={t("tasks.fieldTitle")}
        maxLength={200}
        required
        className="h-[52px] rounded-2xl px-4 text-base md:h-12 md:px-4 md:text-[15px]"
      />
      <div className="flex flex-wrap gap-2">
        <ChipSelect
          label={t("tasks.fieldDue")}
          icon={CalendarDays}
          value={due}
          onChange={setDue}
          options={[
            { value: "today", label: t("calendar.today") },
            { value: "tomorrow", label: t("add.tomorrow") },
            { value: "none", label: t("add.noDate") },
          ]}
        />
        <ChipSelect
          label={t("tasks.fieldPriority")}
          icon={Flag}
          value={priority}
          onChange={setPriority}
          options={PRIORITY_OPTIONS.map((p) => ({ value: p, label: t(PRIORITY_KEY[p]) }))}
        />
        <ChipSelect
          label={t("tasks.fieldProject")}
          icon={FolderKanban}
          value={projectId}
          onChange={setProjectId}
          options={[{ value: "", label: t("tasks.noProject") }, ...(projects.data?.items ?? []).map((p) => ({ value: p.id, label: p.name }))]}
        />
        <ChipSelect
          label={t("notes.tagsLabel")}
          icon={Tag}
          value={tagId}
          onChange={setTagId}
          options={[{ value: "", label: t("add.noTag") }, ...(tags.data ?? []).map((tag) => ({ value: tag.id, label: tag.name }))]}
        />
      </div>
      <div className="grid grid-cols-4 gap-1 md:hidden">
        {OTHER_NEW.map((other) => (
          <button
            key={other.href}
            type="button"
            className="h-11 cursor-pointer truncate rounded-full text-sm font-medium text-fg-2"
            onClick={() => {
              close();
              // What is already typed goes along as the title.
              ask({ href: other.href, open: "new", title: text || undefined });
              router.push(other.href);
            }}
          >
            {t(other.label)}
          </button>
        ))}
      </div>
      <div className="sheet-foot">
        <Button type="submit" size="lg" className="w-full md:h-11" disabled={!text || create.isPending}>
          {t("add.submit")}
        </Button>
      </div>
    </form>
  );
}
