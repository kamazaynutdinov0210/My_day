"use client";

import type { Reminder, ReminderChannel, ReminderStatus } from "@my-day/types";
import { Badge, Button, Card, CardContent, Input, Skeleton, StateMessage, fieldClass, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { minutesOfDay, zonedLocalToUtc, zonedYmd } from "@/lib/time";

const CHANNELS: ReminderChannel[] = ["BROWSER", "EMAIL", "TELEGRAM"];

const STATUS_TONE: Record<ReminderStatus, "accent" | "good" | "muted" | "bad"> = {
  SCHEDULED: "accent",
  PROCESSING: "accent",
  SENT: "good",
  DISMISSED: "muted",
  FAILED: "bad",
  CANCELLED: "muted",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO instant → value for <input type="datetime-local"> in the user's timezone. */
function toLocalInput(iso: string, tz: string): string {
  const mins = minutesOfDay(iso, tz);
  return `${zonedYmd(iso, tz)}T${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

const fmtDateTime = (iso: string, tz: string, dateLocale: string) =>
  new Intl.DateTimeFormat(dateLocale, { timeZone: tz, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

export default function RemindersPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [remindAt, setRemindAt] = useState("");
  const [channel, setChannel] = useState<ReminderChannel>("BROWSER");

  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";

  const reminders = useQuery({ queryKey: ["reminders"], queryFn: () => api.reminders.list({ page: 1, pageSize: 50 }) });

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["reminders"] });

  const createMut = useMutation({
    mutationFn: () => api.reminders.create({ title: title.trim(), remindAt: zonedLocalToUtc(remindAt, tz), channel }),
    onSuccess: () => {
      setTitle("");
      setRemindAt("");
      setChannel("BROWSER");
      toast(t("reminders.created"));
      invalidate();
    },
    onError: (e) => toast(t("reminders.createFailed"), { tone: "error", description: e.message }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim() && remindAt) createMut.mutate();
  };

  const items = reminders.data?.items ?? [];

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.reminders")}</h1>
        <p className="mt-1 text-sm text-muted">{t("reminders.subtitle", { tz })}</p>
      </header>

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("reminders.titleLabel")}</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("reminders.titlePlaceholder")} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("reminders.remindAtLabel")}</span>
              <Input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("reminders.channelLabel")}</span>
              <select
                aria-label={t("reminders.channelAria")}
                value={channel}
                onChange={(e) => setChannel(e.target.value as ReminderChannel)}
                className={`${fieldClass} min-w-32`}
              >
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t(`reminder.channel.${c}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-3">
              <Button type="submit" disabled={!title.trim() || !remindAt || createMut.isPending}>
                <Plus className="h-4 w-4" aria-hidden />
                {createMut.isPending ? t("reminders.creating") : t("reminders.create")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {reminders.isPending && (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20 w-2/3" />
        </div>
      )}

      {reminders.isError && (
        <StateMessage
          tone="error"
          title={t("reminders.loadFailed")}
          hint={reminders.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => reminders.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {!reminders.isPending && !reminders.isError && items.length === 0 && (
        <StateMessage
          icon={<BellRing className="h-5 w-5" aria-hidden />}
          align="center"
          title={t("reminders.emptyTitle")}
          hint={t("reminders.emptyHint")}
        />
      )}

      <div className="space-y-2">
        {items.map((r) => (
          <ReminderRow key={r.id} reminder={r} tz={tz} />
        ))}
      </div>
    </div>
  );
}

function ReminderRow({ reminder: r, tz }: { reminder: Reminder; tz: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(r.title);
  const [remindAt, setRemindAt] = useState(() => toLocalInput(r.remindAt, tz));

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["reminders"] });

  const updateMut = useMutation({
    mutationFn: () => api.reminders.update(r.id, { title: title.trim(), remindAt: zonedLocalToUtc(remindAt, tz) }),
    onSuccess: () => {
      setEditing(false);
      toast(t("reminders.updated"));
      invalidate();
    },
    onError: (e) => toast(t("reminders.updateFailed"), { tone: "error", description: e.message }),
  });

  const deleteMut = useMutation({
    mutationFn: () => api.reminders.remove(r.id),
    onSuccess: () => {
      toast(t("reminders.deleted"));
      invalidate();
    },
    onError: (e) => toast(t("reminders.deleteFailed"), { tone: "error", description: e.message }),
  });

  if (editing) {
    return (
      <Card>
        <CardContent className="pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim() && remindAt) updateMut.mutate();
            }}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("reminders.titleLabel")}</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("reminders.remindAtLabel")}</span>
              <Input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} />
            </label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={!title.trim() || !remindAt || updateMut.isPending}>
                {updateMut.isPending ? t("reminders.saving") : t("common.save")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 pt-4">
        <div className="min-w-0">
          <p className="font-medium break-words">{r.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={STATUS_TONE[r.status]}>{t(`reminder.status.${r.status}` as MessageKey)}</Badge>
            <Badge tone="outline">{t(`reminder.channel.${r.channel}` as MessageKey)}</Badge>
            <time dateTime={r.remindAt} className="text-xs text-muted">
              {fmtDateTime(r.remindAt, tz, dateLocale)}
            </time>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {r.status === "SCHEDULED" && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted hover:text-fg"
              aria-label={t("reminders.editAria", { title: r.title })}
              onClick={() => setEditing(true)}
            >
              <Pencil className="h-4 w-4" aria-hidden />
            </Button>
          )}
          {confirming ? (
            <span className="flex items-center gap-1.5 text-xs">
              <span className="text-bad">{t("reminders.deleteAsk")}</span>
              <Button variant="destructive" size="sm" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate()}>
                {t("common.delete")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                {t("common.cancel")}
              </Button>
            </span>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted hover:text-bad"
              aria-label={t("reminders.deleteAria", { title: r.title })}
              onClick={() => setConfirming(true)}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
