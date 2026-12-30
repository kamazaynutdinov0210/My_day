"use client";

import type { TotpChallengeResult, User } from "@my-day/types";
import { Button, Input } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Problem, isRefusal } from "./auth-frame";

/** Second step of signing in: a code from the authenticator app, or one of the backup codes. */
export function CodeForm({ challenge, onDone }: { challenge: TotpChallengeResult; onDone: (user: User) => void }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const check = useMutation({
    mutationFn: () => api.auth.loginTotp({ challengeId: challenge.challengeId, challengeToken: challenge.challengeToken, code: code.trim() }),
    onSuccess: ({ user }) => onDone(user),
  });
  const busy = check.isPending || check.isSuccess;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) check.mutate();
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t("auth.totpCode")}>
        <Input
          autoFocus
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={32}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            check.reset();
          }}
          className="tracking-[0.08em]"
        />
      </Field>
      {check.isError && <Problem>{isRefusal(check.error) ? t("auth.totpWrong") : check.error.message}</Problem>}
      <Button type="submit" size="lg" disabled={busy || code.trim().length < 6} className="mt-1 w-full">
        {t(busy ? "auth.pleaseWait" : "auth.totpVerify")}
      </Button>
    </form>
  );
}
