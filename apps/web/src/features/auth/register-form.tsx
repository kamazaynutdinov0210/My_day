"use client";

import { ApiError } from "@my-day/api-client";
import { Button, Input, StateMessage } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import { Check, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { PASSWORD_MIN, PasswordInput, PasswordStrength } from "@/components/password-input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Problem, goToMistake, isEmail } from "./auth-frame";
import type { Credentials } from "./sign-in-form";

/** Whether an address is already taken is never said: the answer is the same for all of them. */
export function RegisterForm({ onDone, onAgain }: { onDone: (account: Credentials) => void; onAgain: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);

  const signUp = useMutation({
    mutationFn: () => api.auth.register({ name: name.trim(), email: email.trim(), password, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    onSuccess: () => onDone({ email: email.trim(), password }),
  });
  const refused = (field: string) => signUp.error instanceof ApiError && Boolean(signUp.error.fieldError(field));
  const nameWrong = tried && (!name.trim() || refused("name"));
  const emailWrong = tried && (!isEmail(email) || refused("email"));
  const passwordWrong = tried && (password.length < PASSWORD_MIN || refused("password"));
  const differs = repeat !== "" && repeat !== password;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (signUp.isPending) return;
    setTried(true);
    if (name.trim() && isEmail(email) && password.length >= PASSWORD_MIN && repeat === password) signUp.mutate();
    else goToMistake(e.currentTarget);
  };
  const change = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    signUp.reset();
  };

  if (signUp.isSuccess)
    return (
      <StateMessage
        align="center"
        icon={<MailCheck className="h-5 w-5" aria-hidden />}
        title={t("auth.forgotCheckEmail")}
        hint={t("auth.registerCheckInbox")}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              signUp.reset();
              onAgain();
            }}
          >
            {t("auth.forgotTryDifferent")}
          </Button>
        }
      />
    );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t("auth.fullName")} error={nameWrong ? t("auth.nameNeeded") : undefined}>
        <Input autoComplete="name" maxLength={120} value={name} onChange={change(setName)} />
      </Field>
      <Field label={t("auth.email")} error={emailWrong ? t("auth.emailWrong") : undefined}>
        <Input type="email" autoComplete="email" value={email} onChange={change(setEmail)} />
      </Field>
      <div>
        <Field label={t("auth.password")} error={passwordWrong ? t("auth.passwordHelp") : undefined}>
          <PasswordInput autoComplete="new-password" maxLength={128} value={password} onChange={change(setPassword)} />
        </Field>
        <PasswordStrength password={password} />
        {!password && !passwordWrong && <p className="mt-1.5 text-[13px] text-muted">{t("auth.passwordHelp")}</p>}
      </div>
      <Field label={t("auth.confirmPassword")} error={differs || (tried && !repeat) ? t("auth.passwordsMismatch") : undefined}>
        <PasswordInput autoComplete="new-password" maxLength={128} value={repeat} onChange={change(setRepeat)} />
      </Field>
      <label className="flex cursor-pointer items-start gap-3 py-1 text-sm leading-snug text-fg-2 md:text-[13px]">
        <span className="relative mt-px h-[18px] w-[18px] shrink-0">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="peer h-full w-full cursor-pointer appearance-none rounded-[6px] border border-control bg-input transition-colors checked:border-btn checked:bg-btn focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong"
          />
          <Check strokeWidth={3} aria-hidden className="pointer-events-none absolute inset-0 m-auto h-3 w-3 text-btn-fg opacity-0 transition-opacity peer-checked:opacity-100" />
        </span>
        <span>
          {t("auth.agreePrefix")}{" "}
          <Link href="/terms" className="text-accent-strong underline underline-offset-2">
            {t("auth.terms")}
          </Link>{" "}
          {t("auth.and")}{" "}
          <Link href="/privacy" className="text-accent-strong underline underline-offset-2">
            {t("auth.privacy")}
          </Link>
        </span>
      </label>
      {signUp.isError && !refused("name") && !refused("email") && !refused("password") && <Problem>{signUp.error.message}</Problem>}
      <Button type="submit" size="lg" disabled={signUp.isPending || !agreed || differs} className="w-full">
        {t(signUp.isPending ? "auth.pleaseWait" : "auth.createAccount")}
      </Button>
    </form>
  );
}
