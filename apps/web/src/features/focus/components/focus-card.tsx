"use client";

import { Button, Card, CardHeader, CardTitle, Ring, Skeleton, StateMessage, buttonClass, cn } from "@my-day/ui";
import { ChevronRight, ListChecks, Maximize2, Pause, Play } from "lucide-react";
import Link from "next/link";
import { ChipSelect } from "@/components/chip-select";
import { useI18n } from "@/lib/i18n";
import { formatDuration } from "@/lib/time";
import { formatClock } from "../session";
import { useFocus, useTaskTitles, type Focus } from "../use-focus";

/** What the session is about: its task, else its note. */
export function useFocusTitle(focus: Focus): string {
  const { t } = useI18n();
  const titleOf = useTaskTitles(focus);
  return titleOf(focus.taskId) ?? (focus.note.trim() || t("dashboard.timeNoTask"));
}

/** Start, pause or continue, whichever fits. */
export function RunButton({ focus, size = "md" }: { focus: Focus; size?: "md" | "lg" }) {
  const { t } = useI18n();
  const running = focus.state === "running";
  const Icon = running ? Pause : Play;
  return (
    <Button size={size} disabled={focus.busy || !focus.entries.data} onClick={() => (running ? focus.pause() : focus.start())}>
      <Icon className="h-[15px] w-[15px]" fill="currentColor" strokeWidth={1} aria-hidden />
      {t(running ? "focus.pause" : focus.state === "paused" ? "focus.continue" : "focus.start")}
    </Button>
  );
}

/** The focus timer on My Day: a panel with the ring on wide screens, a line that opens the focus page on phones. */
export function FocusCard() {
  const { t, locale } = useI18n();
  const focus = useFocus();
  const title = useFocusTitle(focus);
  const { state, ms, part, entries } = focus;
  const today = t("focus.focusedToday", { duration: formatDuration(focus.todayMinutes, locale) });

  return (
    <>
      <Card className="hidden flex-col md:flex">
        <CardHeader>
          <CardTitle>{t("nav.focus")}</CardTitle>
          <Link href="/focus" aria-label={t("focus.openFull")} title={t("focus.openFull")} className={cn(buttonClass({ variant: "ghost", size: "icon" }), "-mr-2")}>
            <Maximize2 className="h-[15px] w-[15px]" aria-hidden />
          </Link>
        </CardHeader>
        {entries.isError ? (
          <StateMessage
            tone="error"
            title={t("dashboard.timeFailed")}
            hint={entries.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => entries.refetch()}>
                {t("dashboard.retry")}
              </Button>
            }
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center">
            <Ring value={part} size={176} width={10} tip={state !== "idle"} className="mb-3.5 mt-1">
              {entries.data ? <span className="text-[34px] font-semibold tabular-nums tracking-[-0.03em]">{formatClock(ms)}</span> : <Skeleton className="h-9 w-24" />}
            </Ring>
            {state === "idle" ? (
              <ChipSelect
                label={t("dashboard.timeTaskLabel")}
                icon={ListChecks}
                value={focus.taskId}
                onChange={(taskId) => focus.choose({ taskId })}
                options={[{ value: "", label: t("dashboard.timeNoTask") }, ...focus.tasks.map((task) => ({ value: task.id, label: task.title }))]}
              />
            ) : (
              <p className="w-full truncate text-center font-medium">{title}</p>
            )}
            <p className="mt-1.5 text-center text-[12.5px] text-fg-2">{state === "paused" ? `${t("focus.paused")}. ${today}` : today}</p>
            <div className="mt-3.5 flex flex-wrap justify-center gap-2">
              <RunButton focus={focus} />
              {state === "paused" && (
                <Button variant="ghost" onClick={focus.finish}>
                  {t("focus.finish")}
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      <Link href="/focus" className="pane flex items-center gap-3.5 rounded-xl px-4 py-3.5 [transition:scale_0.3s_var(--ease)] active:scale-[0.985] md:hidden">
        <Ring value={part} size={46} width={5} />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold tabular-nums">{state === "idle" ? t("nav.focus") : formatClock(ms)}</span>
          <span className="block truncate text-[13px] text-fg-2">{state === "idle" ? today : state === "paused" ? `${t("focus.paused")}, ${title}` : title}</span>
        </span>
        <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted" aria-hidden />
      </Link>
    </>
  );
}
