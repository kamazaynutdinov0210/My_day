"use client";

import type { Reminder, ReminderStatus } from "@my-day/types";
import { Badge, Button, Card, StateMessage, cn, type Tone } from "@my-day/ui";
import { BellRing, Trash2 } from "lucide-react";
import { useState } from "react";
import { AddButton } from "@/components/add-button";
import { ListHeading, ListRow } from "@/components/list-row";
import { PageHead } from "@/components/page-head";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_TIMEZONE } from "@/lib/time";
import { useDeletedIds } from "@/lib/undoable-delete";
import { useRequest } from "@/lib/use-request";
import { useMe } from "@/lib/use-session";
import { useWhen } from "@/lib/use-when";
import { arrives, useDeleteReminder, useReminders } from "./queries";
import { ReminderDialog, type ReminderTarget } from "./reminder-form";

const STATUS_TONE: Record<ReminderStatus, Tone> = {
  SCHEDULED: "accent",
  PROCESSING: "accent",
  SENT: "good",
  DISMISSED: "muted",
  FAILED: "bad",
  CANCELLED: "muted",
};

/** Reminders at a chosen time: the coming ones, the next first, and under them those that are over. */
export function RemindersPage() {
  const { t } = useI18n();
  const tz = useMe().data?.timezone ?? FALLBACK_TIMEZONE;
  const deletedIds = useDeletedIds();
  const deleteReminder = useDeleteReminder();
  const coming = useReminders("coming");
  const past = useReminders("past");
  const [target, setTarget] = useState<ReminderTarget | null>(null);
  const [wanted, setWanted] = useState<string | null>(null);

  const over = (past.data ?? []).filter((r) => !deletedIds.has(r.id));
  // The two lists load one after the other: a reminder that has just gone out can still be in both.
  const ahead = (coming.data ?? []).filter((r) => !deletedIds.has(r.id) && !over.some((x) => x.id === r.id));
  const loaded = coming.data !== undefined && past.data !== undefined;
  const failed = loaded ? null : (coming.error ?? past.error);

  useRequest("/reminders", ({ open, title, at }) => (open === "new" ? setTarget({ reminder: null, start: { title, at } }) : setWanted(open)));
  // Asked for by the assistant: it opens as soon as the list knows it.
  const asked = wanted && ahead.find((r) => r.id === wanted);
  if (asked) {
    setWanted(null);
    setTarget({ reminder: asked });
  }

  const add = () => setTarget({ reminder: null });
  return (
    <div className="max-w-[820px]">
      <PageHead title={t("nav.reminders")}>
        <p className="on-scene text-sm max-md:order-last max-md:-mt-1 max-md:w-full">{t("reminders.subtitle", { tz })}</p>
        <div className="ml-auto">
          <AddButton label={t("add.reminder")} onClick={add} />
        </div>
      </PageHead>

      <Card aria-label={t("nav.reminders")} aria-busy={coming.isFetching || past.isFetching} className="py-1.5 md:py-2.5">
        {failed && (
          <StateMessage
            tone="error"
            title={t("reminders.loadFailed")}
            hint={failed.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void Promise.all([coming.refetch(), past.refetch()])}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {!failed && !loaded && <RowsSkeleton />}
        {loaded && ahead.length + over.length === 0 && (
          <StateMessage
            align="center"
            icon={<BellRing className="h-5 w-5" aria-hidden />}
            title={t("reminders.emptyTitle")}
            hint={t("reminders.emptyHint")}
            action={
              <Button size="sm" onClick={add}>
                {t("reminders.new")}
              </Button>
            }
          />
        )}
        {loaded && ahead.length + over.length > 0 && (
          <ul data-flow data-glide="10">
            {ahead.map((r) => (
              <ReminderRow key={r.id} reminder={r} onOpen={() => setTarget({ reminder: r })} />
            ))}
            {ahead.length === 0 && (
              <li key="none" data-row data-out="none" className="flex min-h-14 items-center text-sm text-muted">
                {t("reminders.nothingAhead")}
              </li>
            )}
            {coming.hasNextPage && <More key="more" busy={coming.isFetchingNextPage} onClick={() => void coming.fetchNextPage()} />}
            {over.length > 0 && <ListHeading key="over">{t("reminders.earlier")}</ListHeading>}
            {over.map((r) => (
              <ReminderRow key={r.id} reminder={r} onDelete={() => deleteReminder(r)} />
            ))}
            {past.hasNextPage && <More key="older" busy={past.isFetchingNextPage} onClick={() => void past.fetchNextPage()} />}
          </ul>
        )}
      </Card>

      <ReminderDialog target={target} tz={tz} onClose={() => setTarget(null)} />
    </div>
  );
}

function More({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <li data-row data-out="none" className="flex justify-center py-3">
      <Button variant="outline" size="sm" disabled={busy} onClick={onClick}>
        {t("common.loadMore")}
      </Button>
    </li>
  );
}

/** A coming reminder opens from anywhere on its line; one that is over can only be removed. */
function ReminderRow({ reminder: r, onOpen, onDelete }: { reminder: Reminder; onOpen?: () => void; onDelete?: () => void }) {
  const { t } = useI18n();
  const when = useWhen();
  const channel = t(`reminder.channel.${r.channel}`);
  const waiting = r.status === "SCHEDULED";
  return (
    <ListRow
      icon={BellRing}
      title={
        waiting ? (
          <button
            type="button"
            onClick={onOpen}
            aria-label={t("reminders.editAria", { title: r.title })}
            className="w-full cursor-pointer break-words text-left outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-accent-strong md:after:-inset-x-2.5"
          >
            {r.title}
          </button>
        ) : (
          r.title
        )
      }
      note={
        <span className="flex flex-wrap gap-x-3">
          <time dateTime={r.remindAt}>{when(r.remindAt)}</time>
          {!waiting && <span className={cn(r.channel === "BROWSER" && "max-md:sr-only")}>{channel}</span>}
        </span>
      }
      state={waiting ? <Badge tone={arrives(r.channel) ? "muted" : "bad"}>{channel}</Badge> : <Badge tone={STATUS_TONE[r.status]}>{t(`reminder.status.${r.status}`)}</Badge>}
      action={
        onDelete && (
          <Button variant="ghost" size="icon" className="-mr-2.5 text-fg-2 md:-mr-2" aria-label={t("reminders.deleteAria", { title: r.title })} onClick={onDelete}>
            <Trash2 className="h-[18px] w-[18px] md:h-4 md:w-4" aria-hidden />
          </Button>
        )
      }
    />
  );
}
