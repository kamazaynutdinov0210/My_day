"use client";

import { Badge, Button, Card, CardContent, Skeleton, StateMessage, useToast } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PlugZap } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDate } from "@/lib/time";

export default function IntegrationsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t, dateLocale } = useI18n();
  const [confirmingProvider, setConfirmingProvider] = useState<string | null>(null);

  const catalog = useQuery({ queryKey: ["integrations-catalog"], queryFn: api.integrations.catalog });
  const accounts = useQuery({ queryKey: ["integrations-accounts"], queryFn: api.integrations.accounts });

  const disconnectMut = useMutation({
    mutationFn: (provider: string) => api.integrations.disconnect(provider),
    onSuccess: () => {
      setConfirmingProvider(null);
      toast(t("integrations.disconnected"));
      void qc.invalidateQueries({ queryKey: ["integrations-accounts"] });
    },
    onError: (e) => toast(t("integrations.disconnectFailed"), { tone: "error", description: e.message }),
  });

  const fmt = (iso: string | null) =>
    iso ? formatDate(iso, dateLocale, { dateStyle: "medium", timeStyle: "short" }) : null;

  const entries = catalog.data ?? [];
  const connectedCount = (accounts.data ?? []).filter((a) => a.status === "CONNECTED").length;
  const loadError = catalog.error ?? accounts.error;

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">{t("nav.integrations")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          {t("integrations.subtitleLead")} <span className="font-medium text-fg">{t("integrations.disabledWord")}</span>{" "}
          {t("integrations.subtitleTail")}
          {!catalog.isPending && entries.length > 0 && (
            <> {t("integrations.countsLine", { total: entries.length, connected: connectedCount })}</>
          )}
        </p>
      </header>

      {(catalog.isPending || accounts.isPending) && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      )}

      {loadError && (
        <StateMessage
          tone="error"
          title={t("integrations.loadFailed")}
          hint={loadError.message}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void catalog.refetch();
                void accounts.refetch();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        />
      )}

      {!catalog.isPending && !loadError && entries.length === 0 && (
        <StateMessage
          icon={<PlugZap className="h-5 w-5" aria-hidden />}
          title={t("integrations.emptyTitle")}
          hint={t("integrations.emptyHint")}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((c) => {
          const account = (accounts.data ?? []).find((a) => a.provider === c.provider);
          const connected = account?.status === "CONNECTED";
          const lastSynced = fmt(account?.lastSyncedAt ?? null);
          const expires = fmt(account?.expiresAt ?? null);
          return (
            <Card key={c.id}>
              <CardContent className="flex flex-col gap-3 pt-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-elevated text-xs font-bold text-accent-strong"
                      aria-hidden
                    >
                      {c.displayName.slice(0, 2).toUpperCase()}
                    </span>
                    <h2 className="min-w-0 font-medium break-words">{c.displayName}</h2>
                  </div>
                  <Badge tone={connected ? "good" : "muted"} className="shrink-0">
                    {account ? t(`integration.status.${account.status}` as MessageKey) : t("integrations.notConnected")}
                  </Badge>
                </div>

                <div className="space-y-0.5 text-xs text-muted">
                  {!c.enabled && <p>{t("integrations.disabledNote")}</p>}
                  {c.enabled && !connected && <p>{t("integrations.setupNote")}</p>}
                  {account?.lastError && <p className="text-bad">{t("integrations.lastError", { error: account.lastError })}</p>}
                  {lastSynced && (
                    <p>
                      {t("integrations.lastSynced")} <time dateTime={account?.lastSyncedAt ?? undefined}>{lastSynced}</time>
                    </p>
                  )}
                  {expires && connected && (
                    <p>
                      {t("integrations.expires")} <time dateTime={account?.expiresAt ?? undefined}>{expires}</time>
                    </p>
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <Badge tone={c.enabled ? "accent" : "outline"}>{c.enabled ? t("integrations.enabled") : t("integrations.disabled")}</Badge>
                  {account &&
                    (confirmingProvider === c.provider ? (
                      <span className="flex items-center gap-1.5 text-xs">
                        <span className="text-bad">{t("integrations.disconnectAsk")}</span>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={disconnectMut.isPending}
                          onClick={() => disconnectMut.mutate(c.provider)}
                        >
                          {t("integrations.disconnect")}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmingProvider(null)}>
                          {t("common.cancel")}
                        </Button>
                      </span>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setConfirmingProvider(c.provider)}>
                        {t("integrations.disconnect")}
                      </Button>
                    ))}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
