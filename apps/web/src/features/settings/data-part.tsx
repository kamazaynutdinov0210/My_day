"use client";

import { useToast } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n } from "@/lib/i18n";
import { DesktopData } from "./desktop-data";
import { Panel, Row, RowButton } from "./row";

/** Everything of the account as one file. The server puts neither passwords nor keys into it. */
function ExportRow() {
  const { t } = useI18n();
  const { toast } = useToast();
  const save = useMutation({
    mutationFn: api.users.exportData,
    onSuccess: (data) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "my-day-export.json";
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: (e) => toast(t("settings.exportFailed"), { tone: "error", description: e.message }),
  });
  return (
    <Row title={t("settings.exportData")} note={t("settings.dataHint")}>
      <RowButton of={t("settings.exportData")} disabled={save.isPending} onClick={() => save.mutate()}>
        {t(save.isPending ? "settings.preparing" : "settings.export")}
      </RowButton>
    </Row>
  );
}

export function DataPart() {
  const { t } = useI18n();
  const [bridge] = useState(getDesktopBridge);
  // In the browser the data lives on the server, so there is nothing to back up or move from here.
  if (bridge) return <DesktopData bridge={bridge} exportRow={<ExportRow />} />;
  return (
    <Panel title={t("settings.dataPart")} isPart>
      <ExportRow />
    </Panel>
  );
}
