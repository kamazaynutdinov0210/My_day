"use client";

import { useToast } from "@my-day/ui";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";

interface Job {
  name: string;
  /** Resolves to the sentence that tells the person how it went, or null when there is nothing to say. */
  run: () => Promise<string | null>;
}

/**
 * Work of the desktop app: backups, restores, keys. One at a time in the whole window, also when the person has moved to
 * another part of Settings meanwhile. How it ended is said in a short note, and what the desktop app reports is read again.
 */
export function useDesktopJob() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const busy = useIsMutating({ mutationKey: ["desktop-job"] }) > 0;
  const job = useMutation({
    mutationKey: ["desktop-job"],
    mutationFn: ({ run }: Job) => run(),
    onSuccess: (said) => {
      if (said) toast(said);
    },
    onError: (e) => toast(t("settings.operationFailed"), { tone: "error", description: e.message }),
    onSettled: () => Promise.all(["desktop-storage", "desktop-backups", "desktop-ai"].map((key) => qc.invalidateQueries({ queryKey: [key] }))),
  });
  return { busy, running: job.isPending ? job.variables.name : null, start: (name: string, run: Job["run"]) => job.mutate({ name, run }) };
}
