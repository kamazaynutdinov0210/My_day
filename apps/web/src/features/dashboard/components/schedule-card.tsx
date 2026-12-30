"use client";

import type { CalendarEvent } from "@my-day/types";
import { Button, Card, CardHeader, CardTitle, StateMessage, cardLinkClass, cn } from "@my-day/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { EventRow } from "@/features/calendar/components/event-row";
import { eventKey, occurrenceOf } from "@/features/calendar/labels";
import { useI18n } from "@/lib/i18n";
import { formatDuration } from "@/lib/time";
import { useUnreadCount } from "@/lib/use-session";
import { useUi } from "@/stores/ui";
import { useTasksDueBefore } from "../queries";

const ROWS = 6;

/** Today's events in order, and the two counts that ask for attention. */
export function ScheduleCard({ events, range, tz, now }: { events: UseQueryResult<CalendarEvent[]>; range: { from: string; to: string }; tz: string; now: Date }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const ask = useUi((s) => s.ask);
  const overdue = useTasksDueBefore(range.from).data?.pagination.totalItems;
  const unread = useUnreadCount();

  const all = events.data ?? [];
  const isOver = (e: CalendarEvent) => Date.parse(e.endAt) <= now.getTime();
  // On a full day the finished part makes room for what is still to come.
  const first = Math.max(0, Math.min(all.findIndex((e) => !isOver(e)), all.length - ROWS));
  const shown = all.slice(first, first + ROWS);
  const next = all.find((e) => Date.parse(e.startAt) > now.getTime());
  const minutes = all.reduce((sum, e) => sum + Math.max(0, (Date.parse(e.endAt) - Date.parse(e.startAt)) / 60_000), 0);

  const count = (href: string, label: string, value: number | undefined, alarm = false) => (
    <Link href={href} data-row className="-mx-2.5 flex min-h-11 items-center justify-between gap-3 rounded-md px-2.5 text-sm md:min-h-9 md:text-[13px]">
      <span className="text-fg-2">{label}</span>
      <span className={cn("font-semibold", alarm && "text-bad")}>{value ?? "–"}</span>
    </Link>
  );

  return (
    <Card className="flex flex-col pb-2 md:pb-3">
      <CardHeader>
        <CardTitle>{t("dashboard.scheduleTitle")}</CardTitle>
        {minutes > 0 && <span className="text-[13px] text-muted md:text-[12.5px]">{formatDuration(Math.round(minutes), locale)}</span>}
      </CardHeader>
      {events.isPending && <RowsSkeleton />}
      {events.isError && (
        <StateMessage
          tone="error"
          title={t("dashboard.eventsFailed")}
          hint={events.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => events.refetch()}>
              {t("dashboard.retry")}
            </Button>
          }
        />
      )}
      {events.data && all.length === 0 && <StateMessage title={t("dashboard.noEventsTitle")} hint={t("dashboard.noEventsHint")} />}
      {shown.length > 0 && (
        <ul data-flow data-glide className="mt-1.5">
          {shown.map((e) => (
            <EventRow
              key={eventKey(e)}
              event={e}
              tz={tz}
              now={now}
              next={e === next}
              onOpen={() => {
                ask({ href: "/calendar", open: e.id, at: occurrenceOf(e) });
                router.push("/calendar");
              }}
            />
          ))}
        </ul>
      )}
      {all.length > shown.length && (
        <Link href="/calendar" className={cn(cardLinkClass, "my-0 -ml-2 w-fit")}>
          {t("dashboard.moreCount", { count: all.length - shown.length })}
        </Link>
      )}
      <div data-glide className="mt-auto pt-1.5">
        <div className="border-t border-line pt-1.5">
          {count("/tasks", t("dashboard.overdueTasks"), overdue, !!overdue)}
          {count("/notifications", t("dashboard.statUnread"), unread)}
        </div>
      </div>
    </Card>
  );
}
