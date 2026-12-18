"use client";

import { Button, Input } from "@my-day/ui";
import { ArrowLeft, CircleCheck, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setStatus("loading");
    setErrorMsg("");
    try {
      await api.auth.forgotPassword({ email });
      setStatus("done");
    } catch (err) {
      // Always show success to prevent account enumeration
      setStatus("done");
      void err;
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-6 py-10">
      <div className="animate-fade-in w-full max-w-sm space-y-8">
        <div>
          <Link href="/login" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t("auth.totpBack")}
          </Link>
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-md bg-accent/15 text-accent-strong">
            <Mail className="h-5 w-5" aria-hidden />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{t("auth.forgotTitle")}</h1>
          <p className="mt-1.5 text-sm text-muted">{t("auth.forgotSubtitle")}</p>
        </div>

        {status === "done" ? (
          <div className="animate-fade-in space-y-4">
            <div className="rounded-md border border-good/30 bg-good/10 p-5 text-center" role="status">
              <CircleCheck className="mx-auto mb-3 h-8 w-8 text-good" aria-hidden />
              <p className="font-medium text-fg">{t("auth.forgotCheckEmail")}</p>
              <p className="mt-1 text-sm text-muted break-words">{t("auth.forgotDone", { email })}</p>
            </div>
            <div className="space-y-1 rounded-md bg-elevated/50 p-4 text-xs text-muted">
              <p className="text-sm font-medium text-fg">{t("auth.forgotDidntReceive")}</p>
              <ul className="list-inside list-disc space-y-0.5">
                <li>{t("auth.forgotTip1")}</li>
                <li>{t("auth.forgotTip2")}</li>
                <li>{t("auth.forgotTip3")}</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatus("idle");
                setEmail("");
              }}
              className="w-full cursor-pointer text-center text-sm text-accent-strong hover:underline"
            >
              {t("auth.forgotTryDifferent")}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted">{t("auth.email")}</span>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                placeholder="you@example.com"
                className="h-11"
              />
            </label>

            {errorMsg && (
              <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                {errorMsg}
              </p>
            )}

            <Button type="submit" className="h-11 w-full" disabled={status === "loading" || !email}>
              {status === "loading" ? t("auth.forgotSending") : t("auth.forgotSend")}
            </Button>

            <div className="flex gap-2.5 rounded-md bg-elevated/40 p-3 text-xs text-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
              <p>
                <span className="mb-1 block font-medium text-fg">{t("auth.forgotSecurityTitle")}</span>
                {t("auth.forgotSecurityBody")}
              </p>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
