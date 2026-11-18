"use client";

import { Button, Skeleton, StateMessage, cn } from "@my-day/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";

const ACTIVE = ["TODO", "IN_PROGRESS", "WAITING"] as const;

export default function PlansPage() {
  const [filter, setFilter] = useState<"all" | "active" | "done">("active");
  const tasks = useQuery({
    queryKey: ["tasks", "plans", filter],
    queryFn: () =>
      api.tasks.list({
        status: filter === "done" ? ["COMPLETED", "CANCELLED"] : [...ACTIVE],
        pageSize: 24,
      }),
    staleTime: 15_000,
  });

  const items = tasks.data?.items ?? [];
  const doneCount = items.filter((t) => t.status === "COMPLETED").length;
  const total = items.length || 1;
  const progress = Math.round((doneCount / total) * 100);

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-fg">Plan Tracer</h1>
          <p className="text-sm text-muted">Current plans as a square grid. Each tile is one task.</p>
        </div>
        <div className="flex gap-2">
          {(["active", "done", "all"] as const).map((f) => (
            <Button
              key={f}
              variant={filter === f ? "primary" : "outline"}
              size="sm"
              onClick={() => setFilter(f)}
            >
              {f === "active" ? "Active" : f === "done" ? "Done" : "All"}
            </Button>
          ))}
        </div>
      </div>

      {/* Square visualization */}
      <div className="mx-auto aspect-square w-full max-w-md">
        <div className="grid h-full w-full grid-cols-6 gap-1.5 rounded-xl border border-line/50 bg-surface p-3">
          {tasks.isPending &&
            Array.from({ length: 36 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square rounded-md" />
            ))}
          {!tasks.isPending &&
            items.slice(0, 36).map((t) => (
              <div
                key={t.id}
                title={t.title}
                className={cn(
                  "aspect-square rounded-md border transition-colors",
                  t.status === "COMPLETED"
                    ? "border-good/40 bg-good/20"
                    : t.status === "IN_PROGRESS"
                      ? "border-accent/40 bg-accent/20"
                      : t.priority === "URGENT" || t.priority === "HIGH"
                        ? "border-bad/40 bg-bad/10"
                        : "border-line/40 bg-raised",
                )}
              />
            ))}
          {!tasks.isPending &&
            Array.from({ length: Math.max(0, 36 - items.length) }).map((_, i) => (
              <div key={`empty-${i}`} className="aspect-square rounded-md border border-dashed border-line/30" />
            ))}
        </div>
      </div>

      <div className="flex items-center justify-between text-sm">
        <span className="text-muted">
          {items.length} plans · {doneCount} done
        </span>
        <span className="font-medium tabular-nums">{progress}% complete</span>
      </div>

      {tasks.isError && (
        <StateMessage
          tone="error"
          title="Failed to load plans"
          hint={tasks.error.message}
          action={<Button variant="outline" size="sm" onClick={() => tasks.refetch()}>Retry</Button>}
        />
      )}

      {items.length === 0 && !tasks.isPending && (
        <StateMessage title="No plans here" hint="Create tasks and they will appear as squares." />
      )}
    </div>
  );
}
