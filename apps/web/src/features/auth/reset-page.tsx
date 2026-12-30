"use client";

import { Button, StateMessage, buttonClass } from "@my-day/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Unlink } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { PASSWORD_MIN, PasswordInput, PasswordStrength } from "@/components/password-input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useUrlToken } from "@/lib/url-token";
import { AuthFrame, BackToSignIn, LinkProblem, Problem, isRefusal } from "./auth-frame";

/** Opened from the email about a forgotten password. */
export function ResetPage() {
  const { t } = useI18n();
  const token = useUrlToken();
  const link = useQuery({
    queryKey: ["reset-link", token],
    queryFn: () => api.auth.verifyResetToken(token!),
    enabled: Boolean(token),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  /** The link was used up while the form was open. */
  const [usedUp, setUsedUp] = useState(false);
  const [saved, setSaved] = useState(false);

  const invalid = usedUp || token === "" || link.data?.valid === false || isRefusal(link.error);
  const step = saved ? "saved" : invalid ? "invalid" : link.isError ? "failed" : link.data ? "form" : "checking";
  return (
    <AuthFrame title={t("auth.resetTitle")} note={step === "form" ? t("auth.resetSubtitle") : undefined} step={step} below={<BackToSignIn />}>
      {step === "saved" && (
        <StateMessage
          align="center"
          icon={<CircleCheck className="h-5 w-5" aria-hidden />}
          title={t("auth.resetUpdatedTitle")}
          hint={t("auth.resetUpdatedBody")}
          action={
            <Link replace href="/login" className={buttonClass()}>
              {t("auth.resetContinue")}
            </Link>
          }
        />
      )}
      {step === "invalid" && (
        <StateMessage
          align="center"
          tone="error"
          icon={<Unlink className="h-5 w-5" aria-hidden />}
          title={t("auth.resetInvalidTitle")}
          hint={t("auth.resetInvalidBody")}
          action={
            <Link href="/forgot-password" className={buttonClass()}>
              {t("auth.resetRequestNew")}
            </Link>
          }
        />
      )}
      {step === "failed" && <LinkProblem query={link} />}
      {step === "checking" && (
        <p role="status" className="py-10 text-center text-sm text-muted">
          {t("auth.resetVerifying")}
        </p>
      )}
      {step === "form" && <NewPasswordForm token={token!} onSaved={() => setSaved(true)} onUsedUp={() => setUsedUp(true)} />}
    </AuthFrame>
  );
}

function NewPasswordForm({ token, onSaved, onUsedUp }: { token: string; onSaved: () => void; onUsedUp: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const save = useMutation({
    mutationFn: () => api.auth.resetPassword({ token, password }),
    onSuccess: onSaved,
    onError: (e) => isRefusal(e) && onUsedUp(),
  });
  const differs = repeat !== "" && repeat !== password;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate();
  };
  const change = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    save.reset();
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div>
        <Field label={t("auth.resetNewPassword")}>
          <PasswordInput autoComplete="new-password" maxLength={128} value={password} onChange={change(setPassword)} />
        </Field>
        <PasswordStrength password={password} />
        {password.length < PASSWORD_MIN && <p className="mt-1.5 text-[13px] text-muted">{t("auth.passwordHelp")}</p>}
      </div>
      <Field label={t("auth.resetConfirmLabel")} error={differs ? t("auth.passwordsMismatch") : undefined}>
        <PasswordInput autoComplete="new-password" maxLength={128} value={repeat} onChange={change(setRepeat)} />
      </Field>
      {save.isError && !isRefusal(save.error) && <Problem>{save.error.message}</Problem>}
      <Button type="submit" size="lg" disabled={save.isPending || password.length < PASSWORD_MIN || password !== repeat} className="mt-1 w-full">
        {t(save.isPending ? "auth.resetUpdating" : "auth.resetTitle")}
      </Button>
    </form>
  );
}
