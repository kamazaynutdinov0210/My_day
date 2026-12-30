"use client";

import type { IntegrationAccount, IntegrationCatalogEntry, IntegrationStatus } from "@my-day/types";
import { Badge, Button, Card, StateMessage, useToast, type Tone } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlugZap } from "lucide-react";
import { useState } from "react";
import { AskDialog, type Ask } from "@/components/ask-dialog";
import { ListRow } from "@/components/list-row";
import { PageHead } from "@/components/page-head";
import { RowsSkeleton } from "@/components/rows-skeleton";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useWhen } from "@/lib/use-when";

const STATUS_TONE: Record<IntegrationStatus, Tone> = {
  CONNECTED: "good",
  CONNECTING: "info",
  EXPIRED: "warn",
  ERROR: "bad",
  DISCONNECTED: "muted",
};

/** A disconnected account stays on the server, but there is nothing left to disconnect. */
const linked = (account?: IntegrationAccount) => account !== undefined && account.status !== "DISCONNECTED";

/** Other services and whether they are connected. The server knows the state; nothing here is assumed. */
export function IntegrationsPage() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [ask, setAsk] = useState<Ask | null>(null);
  const catalog = useQuery({ queryKey: ["integrations-catalog"], queryFn: api.integrations.catalog });
  const accounts = useQuery({ queryKey: ["integrations-accounts"], queryFn: api.integrations.accounts });
  const disconnect = useMutation({
    mutationFn: (provider: string) => api.integrations.disconnect(provider),
    onSuccess: () => {
      toast(t("integrations.disconnected"));
      void qc.invalidateQueries({ queryKey: ["integrations-accounts"] });
    },
    onError: (e) => toast(t("integrations.disconnectFailed"), { tone: "error", description: e.message }),
  });

  const loaded = catalog.data !== undefined && accounts.data !== undefined;
  const failed = loaded ? null : (catalog.error ?? accounts.error);
  const services = (loaded ? catalog.data : [])
    .map((service) => ({ service, account: accounts.data?.find((a) => a.provider === service.provider) }))
    .sort((a, b) => Number(linked(b.account)) - Number(linked(a.account)));
  const connected = services.filter(({ account }) => account?.status === "CONNECTED").length;

  return (
    <div className="max-w-[820px]">
      <PageHead title={t("nav.integrations")}>
        {services.length > 0 && (
          <p className="on-scene text-sm max-md:-mt-1 max-md:w-full">
            {t("integrations.count", { connected, total: services.length })} {t("integrations.note")}
          </p>
        )}
      </PageHead>

      <Card aria-label={t("nav.integrations")} aria-busy={!loaded && !failed} className="py-1.5 md:py-2.5">
        {failed && (
          <StateMessage
            tone="error"
            title={t("integrations.loadFailed")}
            hint={failed.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void Promise.all([catalog.refetch(), accounts.refetch()])}>
                {t("common.retry")}
              </Button>
            }
          />
        )}
        {!failed && !loaded && <RowsSkeleton />}
        {loaded && services.length === 0 && (
          <StateMessage align="center" icon={<PlugZap className="h-5 w-5" aria-hidden />} title={t("integrations.emptyTitle")} hint={t("integrations.emptyHint")} />
        )}
        {services.length > 0 && (
          <ul data-flow data-glide="10">
            {services.map(({ service, account }) => (
              <ServiceRow
                key={service.id}
                service={service}
                account={linked(account) ? account : undefined}
                busy={disconnect.isPending}
                onDisconnect={() =>
                  setAsk({
                    title: t("integrations.disconnectTitle", { name: service.displayName }),
                    body: t("integrations.disconnectBody"),
                    action: t("integrations.disconnect"),
                    onYes: () => disconnect.mutate(service.provider),
                  })
                }
              />
            ))}
          </ul>
        )}
      </Card>

      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

function ServiceRow({ service, account, busy, onDisconnect }: { service: IntegrationCatalogEntry; account?: IntegrationAccount; busy: boolean; onDisconnect: () => void }) {
  const { t } = useI18n();
  const when = useWhen();
  return (
    <ListRow
      icon={PlugZap}
      title={service.displayName}
      note={
        <>
          {!service.enabled ? <p>{t("integrations.off")}</p> : !account && <p>{t("integrations.notReady")}</p>}
          {account?.lastError && <p className="text-bad">{t("integrations.lastError", { error: account.lastError })}</p>}
          {account?.lastSyncedAt && <p>{t("integrations.synced", { when: when(account.lastSyncedAt) })}</p>}
          {account?.status === "CONNECTED" && account.expiresAt && <p>{t("integrations.until", { when: when(account.expiresAt) })}</p>}
        </>
      }
      state={<Badge tone={STATUS_TONE[account?.status ?? "DISCONNECTED"]}>{t(account ? `integration.status.${account.status}` : "integrations.notConnected")}</Badge>}
      action={
        account && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onDisconnect} aria-label={t("integrations.disconnectTitle", { name: service.displayName })}>
            {t("integrations.disconnect")}
          </Button>
        )
      }
    />
  );
}
