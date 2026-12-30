"use client";

import { ApiError } from "@my-day/api-client";
import { useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { getDesktopBridge, type MyDayDesktop } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { disablePush, enablePush, isPushOn, isPushSupported } from "@/lib/push";
import { Panel, Row, RowButton } from "./row";

export function NotificationsPart() {
  const { t } = useI18n();
  const desktop = getDesktopBridge()?.reminders;
  return (
    <Panel title={t("nav.notifications")} isPart>
      {desktop ? <PopupsRow desktop={desktop} /> : <PushRow />}
    </Panel>
  );
}

/** The desktop program shows its own pop-ups (components/reminder-popups.tsx), as long as Windows lets them through. */
function PopupsRow({ desktop }: { desktop: MyDayDesktop["reminders"] }) {
  const { t } = useI18n();
  const { data: allowed, refetch } = useQuery({ queryKey: ["popups-allowed"], queryFn: () => desktop.allowed(), staleTime: 0, networkMode: "always" });
  // The switch is outside of My Day, so look again when the person comes back.
  useEffect(() => {
    const look = () => void refetch();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [refetch]);

  const name = t("settings.pushTitle");
  return (
    <Row title={name} note={allowed === undefined ? null : t(allowed ? "settings.popups" : "settings.popupsOff")}>
      {allowed === false && (
        <RowButton of={name} onClick={() => void desktop.openSettings()}>
          {t("settings.popupsOpen")}
        </RowButton>
      )}
    </Row>
  );
}

/** Web push: only a browser has it. */
function PushRow() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const supported = isPushSupported();
  const push = useQuery({ queryKey: ["push-here"], queryFn: isPushOn, enabled: supported });
  const turn = useMutation({
    mutationFn: async (on: boolean) => (on ? enablePush() : disablePush()),
    onSuccess: (answer) => {
      if (answer === "denied") toast(t("settings.pushDenied"), { tone: "error" });
    },
    // 503: whoever runs this server has not given it keys for notifications.
    onError: (e) => toast(t("settings.pushFailed"), { tone: "error", description: e instanceof ApiError && e.status === 503 ? t("settings.pushNotSetUp") : e.message }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["push-here"] }),
  });

  const name = t("settings.pushTitle");
  const on = push.data === true;
  return (
    <Row
      title={name}
      note={!supported ? t("settings.pushUnsupported") : push.isError ? push.error.message : push.data === undefined ? t("settings.pushIntro") : on ? t("settings.on") : `${t("settings.off")}. ${t("settings.pushIntro")}`}
    >
      {/* No button before it is known whether to offer "on" or "off". */}
      {supported && !push.isPending && (
        <RowButton of={name} disabled={turn.isPending} onClick={() => turn.mutate(!on)}>
          {t(turn.isPending ? "auth.pleaseWait" : on ? "settings.turnOff" : "settings.turnOn")}
        </RowButton>
      )}
    </Row>
  );
}
