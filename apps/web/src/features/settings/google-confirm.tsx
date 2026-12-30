"use client";

import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { api } from "@/lib/api";
import { useGoogleButton } from "@/lib/google-button";
import { useI18n } from "@/lib/i18n";

/**
 * For accounts without a password: a fresh Google sign-in allows sensitive changes for the next ten minutes.
 * Shows nothing where Google sign-in is not set up.
 */
export function GoogleConfirm({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const confirm = useMutation({ mutationFn: (credential: string) => api.auth.sudo({ credential }), onSuccess: onDone });
  const status = useGoogleButton(box, "signin_with", confirm.mutate);
  if (status === "unavailable") return null;
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-4 text-[13px]">
      <p className="text-muted">{t("settings.sudoGoogleHint")}</p>
      <div ref={box} className="min-h-10" />
      {confirm.isPending && <p className="text-muted">{t("auth.pleaseWait")}</p>}
      {confirm.isSuccess && (
        <p role="status" className="text-good">
          {t("settings.sudoDone")}
        </p>
      )}
      {confirm.isError && (
        <p role="alert" className="text-bad">
          {t("auth.googleFailed")}
        </p>
      )}
    </div>
  );
}
