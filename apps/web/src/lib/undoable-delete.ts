"use client";

import { ApiError } from "@my-day/api-client";
import { useToast } from "@my-day/ui";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback } from "react";
import { create } from "zustand";
import { useI18n } from "@/lib/i18n";

const UNDO_MS = 8000;

/**
 * Deletes are held back while the Undo toast is visible: the item is hidden at
 * once, but the request is sent only when the toast closes. Undo is therefore
 * lossless (same id, same subtasks, comments and reminders), and a crash in
 * between keeps the data.
 */
const commits = new Map<string, () => Promise<void>>();
const useHidden = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }));

function setHidden(id: string, hidden: boolean) {
  useHidden.setState(({ ids }) => {
    const next = new Set(ids);
    if (hidden) next.add(id);
    else next.delete(id);
    return { ids: next };
  });
}

/** Ids that lists must leave out: deleted items, including those that can still be undone. */
export const useDeletedIds = () => useHidden((s) => s.ids);

/** Sends every held-back delete now (sign-out, page close). */
export async function flushPendingDeletes(): Promise<void> {
  await Promise.all([...commits.values()].map((commit) => commit()));
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => void flushPendingDeletes());
}

export interface UndoableDelete {
  id: string;
  /** Toast text, for example "Task deleted". */
  message: string;
  /** Error text if the request fails; the item then comes back. */
  failed: string;
  remove: () => Promise<unknown>;
  /** Query keys to refresh after the delete is done. */
  refresh: QueryKey[];
}

export function useUndoableDelete() {
  const { toast } = useToast();
  const { t } = useI18n();
  const qc = useQueryClient();

  return useCallback(
    ({ id, message, failed, remove, refresh }: UndoableDelete) => {
      if (commits.has(id)) return;
      let closeToast = () => {};

      const commit = async () => {
        if (!commits.delete(id)) return;
        closeToast();
        try {
          await remove();
        } catch (error) {
          // Already gone (removed elsewhere or with its parent) is the wanted result.
          if (!(error instanceof ApiError && error.status === 404)) {
            setHidden(id, false);
            toast(failed, { tone: "error", description: error instanceof Error ? error.message : undefined });
            return;
          }
        }
        await Promise.all(refresh.map((queryKey) => qc.invalidateQueries({ queryKey })));
      };

      commits.set(id, commit);
      setHidden(id, true);
      closeToast = toast(message, {
        duration: UNDO_MS,
        action: {
          label: t("common.undo"),
          onClick: () => {
            if (commits.delete(id)) setHidden(id, false);
          },
        },
        onExpire: () => void commit(),
      });
    },
    [qc, t, toast],
  );
}
