"use client";

import type { AIProposedAction } from "@my-day/types";
import { Badge, Button, cn, toneFill, useToast, type Tone } from "@my-day/ui";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { CALENDAR_REFRESH } from "@/features/calendar/labels";
import { HABIT_REFRESH } from "@/features/habits/queries";
import { PRIORITY_KEY } from "@/features/tasks/labels";
import { TASK_REFRESH } from "@/features/tasks/queries";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE, formatDate, formatTime, formatTimeRange, weekdayName } from "@/lib/time";
import { useMe } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { change, type Entry } from "./conversation";

const KIND: Record<AIProposedAction["type"], { tone: Tone; href: string; refresh: QueryKey[] }> = {
  create_task: { tone: "accent", href: "/tasks", refresh: TASK_REFRESH },
  create_calendar_event: { tone: "info", href: "/calendar", refresh: CALENDAR_REFRESH },
  create_reminder: { tone: "prio", href: "/reminders", refresh: [["reminders"]] },
  create_habit: { tone: "warn", href: "/habits", refresh: HABIT_REFRESH },
};

/** What the assistant would add. Only the person's click saves it. */
export function ActionCard({ entry, action }: { entry: Entry; action: AIProposedAction }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const ask = useUi((s) => s.ask);
  const { tone, href, refresh } = KIND[action.type];
  const details = useDetails(action);
  const title = ("name" in action.input ? action.input.name : action.input.title) || t("ai.untitled");
  const add = useMutation({
    mutationFn: () => api.ai.confirm({ action, confirmed: true }),
    onSuccess: (created) => {
      change(entry.id, { status: "added", createdId: created.id });
      for (const queryKey of refresh) void qc.invalidateQueries({ queryKey });
    },
    onError: (error) => toast(t("ai.addFailed"), { tone: "error", description: error.message }),
  });

  const open = () => {
    // The habits page has no way to open one habit yet, so it only shows them.
    if (entry.createdId && action.type !== "create_habit")
      ask({ href, open: entry.createdId, at: action.type === "create_calendar_event" ? action.input.startAt : undefined });
    router.push(href);
  };

  return (
    <section aria-label={`${t(`ai.action.${action.type}`)}: ${title}`} className="animate-content-in mt-3 rounded-[18px] border border-line bg-card px-[18px] py-4 shadow-card">
      <div className="flex items-stretch gap-3">
        <span aria-hidden className={cn("min-h-[38px] w-1 shrink-0 rounded-full", toneFill[tone])} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-semibold md:text-sm">{title}</p>
          <p className="text-[13px] text-fg-2 first-letter:uppercase">{details}</p>
          {"description" in action.input && action.input.description && <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-fg-2">{action.input.description}</p>}
        </div>
      </div>
      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        {entry.status === "open" ? (
          <>
            <Button className="max-md:w-full" onClick={() => add.mutate()} disabled={add.isPending}>
              {t(add.isPending ? "ai.applying" : `ai.add.${action.type}`)}
            </Button>
            <Button variant="outline" onClick={() => change(entry.id, { status: "refused" })} disabled={add.isPending}>
              {t("ai.dismiss")}
            </Button>
          </>
        ) : (
          <>
            <Badge tone={entry.status === "added" ? "good" : "muted"}>{t(entry.status === "added" ? "ai.applied" : "ai.dismissed")}</Badge>
            {entry.status === "added" && (
              <Button variant="ghost" size="sm" onClick={open}>
                {t("ai.open")}
              </Button>
            )}
          </>
        )}
        <details className="ml-auto text-[13px] text-muted open:w-full">
          <summary className="flex min-h-10 cursor-pointer items-center rounded-md md:min-h-0">{t("ai.rawData")}</summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-bg/60 p-3 text-xs">{JSON.stringify(action, null, 2)}</pre>
        </details>
      </div>
    </section>
  );
}

/** The day, the time and what else matters for this kind, in one line. */
function useDetails(action: AIProposedAction): string {
  const { t, dateLocale } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const day = (iso: string) => formatDate(iso, dateLocale, { timeZone: tz, weekday: "long", day: "numeric", month: "long" });
  switch (action.type) {
    case "create_task": {
      const { dueDate, priority } = action.input;
      return [dueDate && `${t("ai.detailDue")}: ${day(dueDate)}`, priority && `${t("ai.detailPriority")}: ${t(PRIORITY_KEY[priority])}`].filter(Boolean).join(", ");
    }
    case "create_calendar_event":
      return `${day(action.input.startAt)}, ${formatTimeRange(action.input.startAt, action.input.endAt, tz, dateLocale)}`;
    case "create_reminder":
      return `${day(action.input.remindAt)}, ${formatTime(action.input.remindAt, tz, dateLocale)}`;
    case "create_habit": {
      const { scheduleDays = [], reminderTime } = action.input;
      const days = scheduleDays.length > 0 ? scheduleDays.map((weekday) => weekdayName(weekday, dateLocale, "short")).join(", ") : t("habits.everyDay");
      return [days, reminderTime].filter(Boolean).join(", ");
    }
  }
}
