"use client";

import type { Notification, NotificationType } from "@my-day/types";
import { Badge, Button, Card, Segmented, StateMessage, cn, useToast } from "@my-day/ui";
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, CalendarDays, Check, CheckCheck, FolderKanban, Info, ListChecks, MessageSquare, PlugZap, Sparkles, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { ListRow } from "@/components/list-row";
import { PageHead } from "@/components/page-head";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useUnreadCount } from "@/lib/use-session";
import { useWhen } from "@/lib/use-when";
import { habitName } from "./habit-name";

const TYPE_ICON: Record<NotificationType, LucideIcon> = {
  TASK: ListChecks,
  PROJECT: FolderKanban,
  EVENT: CalendarDays,
  REMINDER: BellRing,
  MESSAGE: MessageSquare,
  INTEGRATION: PlugZap,
  SYSTEM: Info,
  AI: Sparkles,
};

type Filter = "all" | "unread";

export function NotificationsPage() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const unread = useUnreadCount();
  const list = useInfiniteQuery({
    queryKey: ["notifications", filter],
    queryFn: ({ pageParam }) => api.notifications.list({ page: pageParam, pageSize: 50, read: filter === "unread" ? false : undefined }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) => (pagination.page < pagination.totalPages ? pagination.page + 1 : undefined),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["notifications"] });
    void qc.invalidateQueries({ queryKey: ["notifications-unread"] });
  };
  const markRead = useMutation({
    mutationFn: (id: string) => api.notifications.markRead(id),
    onSuccess: refresh,
    onError: (e) => toast(t("notifications.markReadFailed"), { tone: "error", description: e.message }),
  });
  const markAll = useMutation({
    mutationFn: api.notifications.markAllRead,
    onSuccess: () => {
      toast(t("notifications.markedAll"));
      refresh();
    },
    onError: (e) => toast(t("notifications.markAllFailed"), { tone: "error", description: e.message }),
  });

  return (
    <div className="max-w-[820px]">
      <PageHead title={t("nav.notifications")}>
        <p aria-live="polite" className="on-scene text-sm max-md:order-1 max-md:-mt-1 max-md:w-full">
          {unread > 0 ? t("notifications.unreadNote", { count: unread }) : t("notifications.emptyUnreadHint")}
        </p>
        <Segmented
          label={t("notifications.filterLabel")}
          className="max-md:order-2 md:ml-auto"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("notifications.filterAll") },
            { value: "unread", label: t("notifications.filterUnread") },
          ]}
        />
        <Button
          variant="secondary"
          className="max-md:ml-auto max-md:w-11 max-md:bg-transparent max-md:px-0"
          aria-label={t("notifications.markAll")}
          disabled={markAll.isPending || unread === 0}
          onClick={() => markAll.mutate()}
        >
          <CheckCheck className="h-[21px] w-[21px] md:h-4 md:w-4" aria-hidden />
          <span className="max-md:hidden">{t("notifications.markAll")}</span>
        </Button>
      </PageHead>

      <Card aria-label={t("nav.notifications")} aria-busy={list.isFetching} className="py-1.5 md:py-2.5">
        {list.isPending && <RowsSkeleton />}
        {list.isError && !list.data && (
          <StateMessage
            tone="error"
            title={t("notifications.loadFailed")}
            hint={list.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {list.data && items.length === 0 && (
          <StateMessage
            align="center"
            icon={<Bell className="h-5 w-5" aria-hidden />}
            title={t(filter === "unread" ? "notifications.emptyUnreadTitle" : "notifications.emptyTitle")}
            hint={filter === "all" ? t("notifications.emptyHint") : undefined}
          />
        )}
        {items.length > 0 && (
          <ul data-flow data-glide="10" className={cn("transition-opacity duration-200", list.isPlaceholderData && "opacity-60")}>
            {items.map((n) => (
              <NotificationRow key={n.id} notification={n} busy={markRead.isPending && markRead.variables === n.id} onRead={() => markRead.mutate(n.id)} />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button variant="outline" size="sm" className="mx-auto my-3 flex" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {t("common.loadMore")}
          </Button>
        )}
      </Card>
    </div>
  );
}

function NotificationRow({ notification: n, busy, onRead }: { notification: Notification; busy: boolean; onRead: () => void }) {
  const { t } = useI18n();
  const when = useWhen();
  const habit = habitName(n);
  const title = habit ? t("notifications.habit", { name: habit }) : n.title;
  // The text of a reminder only repeats its title.
  const text = habit || n.message === `Reminder: ${n.title}` ? "" : n.message;
  return (
    <ListRow
      icon={TYPE_ICON[n.type]}
      title={<span className={cn(!n.read && "font-semibold")}>{title}</span>}
      note={
        <>
          {text && <p>{text}</p>}
          <p className="flex flex-wrap gap-x-3">
            <time dateTime={n.createdAt}>{when(n.createdAt)}</time>
            {/* On phones the icon says it. */}
            <span className="max-md:sr-only">{t(`notif.type.${n.type}`)}</span>
          </p>
        </>
      }
      state={
        <>
          {(n.priority === "URGENT" || n.priority === "HIGH") && <Badge tone={n.priority === "URGENT" ? "bad" : "warn"}>{t(`notif.priority.${n.priority}`)}</Badge>}
          {n.read ? <Badge className="max-md:hidden">{t("notifications.readTag")}</Badge> : <Badge tone="accent">{t("notifications.newTag")}</Badge>}
        </>
      }
      action={
        <Button
          variant="ghost"
          size="icon"
          className={cn("-mr-2.5 text-fg-2 md:-mr-2", n.read && "invisible max-md:hidden")}
          aria-label={t("notifications.markReadAria", { title })}
          disabled={busy}
          onClick={onRead}
        >
          <Check className="h-[18px] w-[18px] md:h-4 md:w-4" aria-hidden />
        </Button>
      }
    />
  );
}
