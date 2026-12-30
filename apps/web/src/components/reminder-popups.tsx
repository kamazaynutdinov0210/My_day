"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { habitName } from "@/features/notifications/habit-name";
import { api } from "@/lib/api";
import { getDesktopBridge, type MyDayDesktop } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { useUi } from "@/stores/ui";

const LOOK_EVERY_MS = 15_000;

/** In the desktop program every reminder that comes to the bell appears as a Windows pop-up as well. */
export function ReminderPopups() {
  const desktop = getDesktopBridge()?.reminders;
  return desktop ? <Popups desktop={desktop} /> : null;
}

function Popups({ desktop }: { desktop: MyDayDesktop["reminders"] }) {
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const unread = useQuery({
    queryKey: ["notifications", "popups"],
    queryFn: () => api.notifications.list({ read: false, type: ["REMINDER"], pageSize: 50 }),
    staleTime: 0,
    refetchInterval: LOOK_EVERY_MS,
    // The server is on this computer: neither a minimised window nor a lost connection may hold a reminder back.
    refetchIntervalInBackground: true,
    networkMode: "always",
  }).data?.items;

  // The program knows which of them it has already shown.
  useEffect(() => {
    if (!unread) return;
    void desktop.show({
      heading: t("nav.reminders"),
      close: t("common.close"),
      notes: unread.map((n) => {
        const habit = habitName(n);
        return {
          id: n.id,
          title: habit ? t("notifications.habit", { name: habit }) : n.title,
          body: t("notif.type.REMINDER"),
          path: n.entityType === "HABIT" ? "/habits" : "/reminders",
          createdAt: n.createdAt,
        };
      }),
    });
    void qc.invalidateQueries({ queryKey: ["notifications-unread"] });
  }, [unread, desktop, t, qc]);

  useEffect(
    () =>
      desktop.onOpen(({ id, path }) => {
        // The window comes forward as it is while something typed is not saved. The reminder waits at the bell.
        if (useUi.getState().unsaved) return;
        useUi.setState({ addOpen: false, paletteOpen: false });
        router.push(path);
        const read = id ? api.notifications.markRead(id).catch(() => undefined) : Promise.resolve();
        void read.then(() => {
          for (const key of ["notifications", "notifications-unread", "reminders"]) void qc.invalidateQueries({ queryKey: [key] });
        });
      }),
    [desktop, router, qc],
  );

  return null;
}
