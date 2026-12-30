"use client";

import type { TimeEntry } from "@my-day/types";
import { Button, Card, CardTitle, Skeleton, StateMessage } from "@my-day/ui";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { formatDate, formatDuration, formatTime, formatTimeRange } from "@/lib/time";
import { sessionLength, useTaskTitles, type Focus } from "../use-focus";

const STEP = 8;

/** What was worked on: today with its total, then earlier days. */
export function SessionHistory({ focus }: { focus: Focus }) {
  const { t, locale, dateLocale } = useI18n();
  const { entries, range, tz } = focus;
  const titleOf = useTaskTitles(focus);
  const [shown, setShown] = useState(STEP);

  const items = entries.data?.items ?? [];
  const today = items.filter((e) => e.startedAt >= range.from);
  const earlier = items.filter((e) => e.startedAt < range.from);

  const row = (e: TimeEntry) => {
    const time = e.endedAt ? formatTimeRange(e.startedAt, e.endedAt, tz, dateLocale) : formatTime(e.startedAt, tz, dateLocale);
    return (
      <li key={e.id} data-row className="-mx-2.5 flex min-h-[54px] items-center gap-3 rounded-md px-2.5 md:min-h-12">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] md:text-[13.5px]">{titleOf(e.taskId) ?? (e.note?.trim() || t("dashboard.timeNoTask"))}</span>
          <span className="block text-[13px] text-fg-2 md:text-xs">
            {e.startedAt < range.from && `${formatDate(e.startedAt, dateLocale, { timeZone: tz, day: "numeric", month: "short" })}, `}
            {time}
          </span>
        </span>
        <span className="shrink-0 text-[13px] font-medium">{e.endedAt ? sessionLength(e.durationMinutes ?? 0, locale) : t("focus.now")}</span>
      </li>
    );
  };

  return (
    <Card>
      <CardTitle>{t("focus.today", { duration: formatDuration(focus.todayMinutes, locale) })}</CardTitle>
      {entries.isPending && (
        <div className="mt-3 space-y-3" aria-busy="true">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      )}
      {entries.isError && (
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
      )}
      {entries.data && items.length === 0 && <p className="mt-2 text-sm text-muted">{t("dashboard.timeEmpty")}</p>}
      {items.length > 0 && (
        <ul data-flow data-glide className="mt-1">
          {today.map(row)}
          {earlier.length > 0 && (
            <li key="earlier" data-row data-out="none" className="pb-1 pt-3 text-[13px] font-semibold text-fg-2 md:text-[12.5px]">
              {t("focus.earlier")}
            </li>
          )}
          {earlier.slice(0, shown).map(row)}
        </ul>
      )}
      {earlier.length > shown && (
        <Button variant="ghost" size="sm" className="-ml-3 mt-1" onClick={() => setShown(shown + STEP * 2)}>
          {t("common.loadMore")}
        </Button>
      )}
    </Card>
  );
}
