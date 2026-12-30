"use client";

import { Button, Card, Skeleton, StateMessage } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useTrackedMinutes } from "@/features/focus/use-focus";
import { formatDuration } from "@/lib/time";
import { useActiveTasks, useTasksDueBefore } from "../queries";

/** Field names differ between stored summaries of older and newer versions. */
interface Stats {
  yesterdayCompleted?: number;
  yesterdayCompletedTasks?: number;
}

/**
 * The daily briefing in one line: how the day looks, and three numbers to compare it with. The stored briefing is
 * written once a day, so everything the page itself knows is taken from there and never disagrees with the cards above.
 */
export function SummaryCard({ events, range, now }: { events: number | undefined; range: { from: string; to: string }; now: Date }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const briefing = useQuery({ queryKey: ["briefing", "today"], queryFn: () => api.briefing.today() });
  const regenerate = useMutation({
    mutationFn: () => api.briefing.generate({}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["briefing"] }),
  });
  const active = useActiveTasks().data?.pagination.totalItems;
  const overdue = useTasksDueBefore(range.from).data?.pagination.totalItems;
  const focused = useTrackedMinutes(range, now);
  const stats = briefing.data?.stats as unknown as Stats | undefined;
  const numbers = stats && [
    [t("dashboard.briefingYesterdayCompleted"), stats.yesterdayCompletedTasks ?? stats.yesterdayCompleted ?? 0],
    [t("dashboard.briefingOverdue"), overdue ?? "–"],
    [t("dashboard.briefingFocusToday"), focused === undefined ? "–" : formatDuration(focused, locale)],
  ];
  const error = regenerate.error ?? briefing.error;

  return (
    <Card aria-label={t("dashboard.briefingTitle")} className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-5 md:gap-y-2.5 md:py-3.5 xl:flex-nowrap">
      {briefing.isPending && <Skeleton className="h-6 w-full max-w-lg" />}
      {error && (
        <StateMessage
          tone="error"
          title={t("dashboard.briefingFailed")}
          hint={error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => briefing.refetch()}>
              {t("dashboard.retry")}
            </Button>
          }
        />
      )}
      {briefing.data && numbers && (
        <>
          <p className="flex min-w-0 items-start gap-3 text-[15px] md:basis-full md:items-center md:text-sm xl:flex-1 xl:basis-0">
            <Sparkles className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent-strong md:mt-0" strokeWidth={1.75} aria-hidden />
            {briefing.data.generatedBy === "ai"
              ? briefing.data.summary
              : t("dashboard.briefingSummary", { meetings: events ?? 0, tasks: active ?? 0 })}
          </p>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
            {numbers.map(([label, value]) => (
              <div key={label} className="flex gap-1.5">
                <dt className="text-fg-2">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <Button variant="secondary" size="sm" className="w-fit" disabled={regenerate.isPending || briefing.isPending} onClick={() => regenerate.mutate()}>
        {t("dashboard.briefingRegenerate")}
      </Button>
    </Card>
  );
}
