"use client";

import type { NotificationPriority } from "@my-day/types";
import { Badge, Button, Card, CardContent, Skeleton, StateMessage, cn, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";

const PRIORITY_TONE: Record<NotificationPriority, "bad" | "warn" | "accent" | "muted"> = {
  URGENT: "bad",
  HIGH: "warn",
  NORMAL: "accent",
  LOW: "muted",
};

type Filter = "all" | "unread";

const FILTER_KEY: Record<Filter, MessageKey> = {
  all: "notifications.filterAll",
  unread: "notifications.filterUnread",
};

export default function NotificationsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");

  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const tz = me.data?.timezone ?? "Asia/Tashkent";

  const list = useQuery({
    queryKey: ["notifications", filter],
    queryFn: () => api.notifications.list({ page: 1, pageSize: 50, read: filter === "unread" ? false : undefined }),
  });
  const unread = useQuery({ queryKey: ["notifications-unread"], queryFn: api.notifications.unreadCount });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["notifications"] });
    void qc.invalidateQueries({ queryKey: ["notifications-unread"] });
  };

  const markReadMut = useMutation({
    mutationFn: (id: string) => api.notifications.markRead(id),
    onSuccess: invalidate,
    onError: (e) => toast(t("notifications.markReadFailed"), { tone: "error", description: e.message }),
  });

  const markAllMut = useMutation({
    mutationFn: api.notifications.markAllRead,
    onSuccess: () => {
      toast(t("notifications.markedAll"));
      invalidate();
    },
    onError: (e) => toast(t("notifications.markAllFailed"), { tone: "error", description: e.message }),
  });

  const items = list.data?.items ?? [];
  const unreadCount = unread.data?.count ?? 0;

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t("nav.notifications")}</h1>
          <p className="mt-1 text-sm text-muted" aria-live="polite">
            {t("shell.unreadCount", { count: unreadCount })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label={t("notifications.filterLabel")} className="flex rounded-md border border-line bg-surface p-1 shadow-card">
            {(["all", "unread"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  filter === f ? "bg-btn text-btn-fg" : "text-muted hover:bg-raised hover:text-fg",
                )}
              >
                {t(FILTER_KEY[f])}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => markAllMut.mutate()} disabled={markAllMut.isPending || unreadCount === 0}>
            <Check className="h-3.5 w-3.5" aria-hidden />
            {markAllMut.isPending ? t("notifications.marking") : t("dashboard.markAllRead")}
          </Button>
        </div>
      </header>

      {list.isPending && (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20 w-2/3" />
        </div>
      )}

      {list.isError && (
        <StateMessage
          tone="error"
          title={t("notifications.loadFailed")}
          hint={list.error.message}
          action={
            <Button variant="outline" size="sm" onClick={() => list.refetch()}>
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {!list.isPending && !list.isError && items.length === 0 && (
        <StateMessage
          icon={<Bell className="h-5 w-5" aria-hidden />}
          align="center"
          title={filter === "unread" ? t("notifications.emptyUnreadTitle") : t("notifications.emptyTitle")}
          hint={filter === "unread" ? t("notifications.emptyUnreadHint") : t("notifications.emptyHint")}
        />
      )}

      <div className="space-y-2">
        {items.map((n) => (
          <Card key={n.id} className={cn(!n.read && "border-l-2 border-l-accent")}>
            <CardContent className="flex items-start justify-between gap-3 pt-4">
              <div className="min-w-0">
                <p className={cn("font-medium break-words", n.read && "text-muted")}>{n.title}</p>
                {n.message && <p className="mt-0.5 text-sm break-words text-muted">{n.message}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={PRIORITY_TONE[n.priority]}>{t(`notif.priority.${n.priority}` as MessageKey)}</Badge>
                  <Badge tone="outline">{t(`notif.type.${n.type}` as MessageKey)}</Badge>
                  <time dateTime={n.createdAt} className="font-mono text-xs tabular-nums text-muted">
                    {new Intl.DateTimeFormat(dateLocale, { timeZone: tz, dateStyle: "medium", timeStyle: "short" }).format(
                      new Date(n.createdAt),
                    )}
                  </time>
                  {n.read ? (
                    <span className="text-xs text-muted">{t("notifications.readTag")}</span>
                  ) : (
                    <span className="text-xs font-medium text-accent-strong">{t("notifications.unreadTag")}</span>
                  )}
                </div>
              </div>
              {!n.read && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-xs text-accent-strong hover:text-accent-strong"
                  disabled={markReadMut.isPending}
                  onClick={() => markReadMut.mutate(n.id)}
                  aria-label={t("notifications.markReadAria", { title: n.title })}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  {t("notifications.markRead")}
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
