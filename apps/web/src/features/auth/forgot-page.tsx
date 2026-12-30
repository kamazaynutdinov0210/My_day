"use client";

import { Button, Input, StateMessage } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { MailCheck, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AuthFrame, BackToSignIn, Problem, goToMistake, isEmail, isRefusal } from "./auth-frame";

/** Asks for a link to set a new password. Whether the address has an account is never said. */
export function ForgotPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [tried, setTried] = useState(false);
  const ask = useMutation({ mutationFn: () => api.auth.forgotPassword({ email: email.trim() }) });
  const refused = isRefusal(ask.error);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (ask.isPending) return;
    setTried(true);
    if (isEmail(email)) ask.mutate();
    else goToMistake(e.currentTarget);
  };

  if (ask.isSuccess)
    return (
      <AuthFrame title={t("auth.forgotTitle")} step="sent" below={<BackToSignIn />}>
        <div className="flex flex-col gap-4">
          <div className="-my-6">
            <StateMessage align="center" icon={<MailCheck className="h-5 w-5" aria-hidden />} title={t("auth.forgotCheckEmail")} hint={t("auth.forgotDone", { email: email.trim() })} />
          </div>
          <div className="rounded-md bg-elevated px-4 py-3.5 text-[13px] leading-normal">
            <p className="font-medium">{t("auth.forgotDidntReceive")}</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted">
              <li>{t("auth.forgotTip1")}</li>
              <li>{t("auth.forgotTip2")}</li>
              <li>{t("auth.forgotTip3")}</li>
            </ul>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              ask.reset();
              setEmail("");
              setTried(false);
            }}
          >
            {t("auth.forgotTryDifferent")}
          </Button>
        </div>
      </AuthFrame>
    );

  return (
    <AuthFrame title={t("auth.forgotTitle")} note={t("auth.forgotSubtitle")} below={<BackToSignIn />}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("auth.email")} error={refused || (tried && !isEmail(email)) ? t("auth.emailWrong") : undefined}>
          <Input
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              ask.reset();
            }}
          />
        </Field>
        {ask.isError && !refused && <Problem>{ask.error.message}</Problem>}
        <Button type="submit" size="lg" disabled={ask.isPending} className="mt-1 w-full">
          {t(ask.isPending ? "auth.forgotSending" : "auth.forgotSend")}
        </Button>
        <p className="mt-1 flex gap-2.5 text-[13px] leading-normal text-muted">
          <ShieldCheck className="mt-px h-[18px] w-[18px] shrink-0 text-accent-strong" aria-hidden />
          <span>
            <span className="block font-medium text-fg">{t("auth.forgotSecurityTitle")}</span>
            {t("auth.forgotSecurityBody")}
          </span>
        </p>
      </form>
    </AuthFrame>
  );
}
