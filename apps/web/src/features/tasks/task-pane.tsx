"use client";

import type { Task } from "@my-day/types";
import { Button, Card, CardHeader, CardTitle, useToast } from "@my-day/ui";
import { X } from "lucide-react";
import { useCallback, type Ref } from "react";
import { useI18n } from "@/lib/i18n";
import { setTaskDraft, useTaskDraft } from "./draft";
import { TaskForm } from "./task-form";

/** The task next to the list. Its unsaved edits survive a look at another page; `question` asks before they would be dropped. */
export function TaskPane({
  ref,
  task,
  tz,
  question,
  onAnswer,
  onDone,
  onClose,
}: {
  ref?: Ref<HTMLDivElement>;
  task: Task;
  tz: string;
  question: boolean;
  /** `true` drops the edits. */
  onAnswer: (drop: boolean) => void;
  onDone: (task: Task) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { id } = task;
  const draft = useTaskDraft.getState().draft;
  const onChange = useCallback((values: Parameters<NonNullable<Parameters<typeof TaskForm>[0]["onChange"]>>[0]) => setTaskDraft(values && { id, values }), [id]);

  return (
    <Card aria-label={t("tasks.details")} className="sticky top-16 self-start md:px-0 md:py-0">
      <div ref={ref} className="max-h-[calc(100dvh-92px)] overflow-y-auto overscroll-contain rounded-[inherit] px-5 py-[18px]">
        <CardHeader className="mb-2">
          <CardTitle>{t("tasks.details")}</CardTitle>
          <Button variant="ghost" size="icon" className="-mr-2" aria-label={t("common.close")} onClick={onClose}>
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </CardHeader>
        {question && (
          <div role="alert" className="mb-3 rounded-md bg-elevated p-3 text-[13px]">
            <p>{t("common.discardAsk")}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button variant="destructive" size="sm" onClick={() => onAnswer(true)}>
                {t("common.discard")}
              </Button>
              <Button variant="outline" size="sm" autoFocus onClick={() => onAnswer(false)}>
                {t("common.keepEditing")}
              </Button>
            </div>
          </div>
        )}
        <div key={id} data-rise>
          <TaskForm
            task={task}
            tz={tz}
            start={draft?.id === id ? draft.values : undefined}
            onChange={onChange}
            onDone={(what) => {
              if (what === "saved") toast(t("tasks.saved"));
              else setTaskDraft(null);
              onDone(task);
            }}
          />
        </div>
      </div>
    </Card>
  );
}
