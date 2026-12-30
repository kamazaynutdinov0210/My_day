"use client";

import { ApiError } from "@my-day/api-client";
import type { AuthLoginResult } from "@my-day/types";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { api } from "@/lib/api";
import { useGoogleButton } from "@/lib/google-button";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { Problem } from "./auth-frame";

const PROBLEMS: Record<number, MessageKey> = { 400: "auth.googleFailed", 401: "auth.googleFailed", 409: "auth.googleUsePassword", 503: "auth.googleUnavailable" };

/** Google's own button above the form, or a line that says why it is missing. */
export function GoogleSignIn({ onResult }: { onResult: (result: AuthLoginResult) => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const signIn = useMutation({ mutationFn: (credential: string) => api.auth.google({ credential }), onSuccess: onResult });
  const status = useGoogleButton(box, "continue_with", signIn.mutate);
  if (status === "unavailable") return <p className="-mt-2 mb-5 text-[13px] text-muted">{t("auth.googleUnavailable")}</p>;
  const known = signIn.error instanceof ApiError ? PROBLEMS[signIn.error.status] : undefined;
  return (
    <div className="mb-5 flex flex-col gap-3">
      {/* Google draws 40 pixels; the room is kept, so nothing jumps when it arrives. */}
      <div ref={box} className="flex min-h-10 justify-center [color-scheme:light]" />
      {signIn.isPending && <p className="text-center text-[13px] text-muted">{t("auth.googleSigningIn")}</p>}
      {signIn.isError && <Problem>{known ? t(known) : signIn.error.message}</Problem>}
      <p className="flex items-center gap-3 text-[13px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t("auth.orEmail")}</p>
    </div>
  );
}
