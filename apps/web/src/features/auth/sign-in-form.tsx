"use client";

import type { AuthLoginResult } from "@my-day/types";
import { Button, Input, cn } from "@my-day/ui";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Problem, goToMistake, isEmail, isRefusal, quietLinkClass } from "./auth-frame";

export interface Credentials {
  email: string;
  password: string;
}

/** `made` is an account that was just created here: only the button is left to press. */
export function SignInForm({ made, onResult }: { made: Credentials | null; onResult: (result: AuthLoginResult) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(made?.email ?? "");
  const [password, setPassword] = useState(made?.password ?? "");
  const [tried, setTried] = useState(false);
  const signIn = useMutation({ mutationFn: () => api.auth.login({ email: email.trim(), password }), onSuccess: onResult });
  const busy = signIn.isPending || signIn.isSuccess;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    if (isEmail(email) && password) signIn.mutate();
    else goToMistake(e.currentTarget);
  };
  const change = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    signIn.reset();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {made && (
        <p role="status" className="text-sm text-good">
          {t("auth.registerDesktopNotice")}
        </p>
      )}
      <Field label={t("auth.email")} error={tried && !isEmail(email) ? t("auth.emailWrong") : undefined}>
        <Input type="email" autoComplete="email" value={email} onChange={change(setEmail)} />
      </Field>
      <Field label={t("auth.password")} error={tried && !password ? t("settings.passwordNeeded") : undefined}>
        <PasswordInput autoComplete="current-password" value={password} onChange={change(setPassword)} />
      </Field>
      {signIn.isError && <Problem>{isRefusal(signIn.error) ? t("auth.wrongLogin") : signIn.error.message}</Problem>}
      <Button type="submit" size="lg" disabled={busy} className="mt-1 w-full">
        {t(busy ? "auth.pleaseWait" : "auth.signIn")}
      </Button>
      <Link href="/forgot-password" className={cn(quietLinkClass, "-my-1.5 self-center text-[15px] md:text-sm")}>
        {t("auth.forgot")}
      </Link>
    </form>
  );
}
