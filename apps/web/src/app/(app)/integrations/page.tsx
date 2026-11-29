"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export default function IntegrationsPage() {
  const catalog = useQuery({ queryKey: ["integrations-catalog"], queryFn: api.integrations.catalog });

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-4xl">
      <h1 className="text-2xl font-semibold text-fg">Integrations</h1>
      <p className="text-sm text-muted">
        External provider sync (Google, Slack, Telegram, etc.) is currently in development and disabled in this release.
      </p>

      {catalog.isPending && <p className="text-muted text-sm">Loading…</p>}

      <div className="grid gap-3 sm:grid-cols-2 opacity-60">
        {(catalog.data ?? []).map((c) => (
          <div key={c.id} className="rounded-xl border border-line/50 bg-surface p-4 flex items-center justify-between">
            <div>
              <p className="font-medium text-fg">{c.displayName}</p>
              <p className="text-xs text-muted">Coming soon</p>
            </div>
            <span className="text-xs px-2 py-1 rounded bg-raised text-muted">Disabled</span>
          </div>
        ))}
      </div>
    </div>
  );
}