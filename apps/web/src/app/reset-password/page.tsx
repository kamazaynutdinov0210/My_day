"use client";

import { Button, cn } from "@my-day/ui";
import { ArrowLeft, CircleCheck, CircleX, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { readUrlToken } from "@/lib/url-token";

function getStrength(pw: string): { score: number; labelKey: MessageKey | null; color: string } {
  if (!pw) return { score: 0, labelKey: null, color: "" };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score, labelKey: "auth.strengthVeryWeak", color: "bg-bad" };
  if (score === 2) return { score, labelKey: "auth.strengthWeak", color: "bg-bad/70" };
  if (score === 3) return { score, labelKey: "auth.strengthFair", color: "bg-warn" };
  if (score === 4) return { score, labelKey: "auth.strengthStrong", color: "bg-good/80" };
  return { score, labelKey: "auth.strengthVeryStrong", color: "bg-good" };
}

function ResetPasswordForm() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const queryToken = params.get("token");
  const [token, setToken] = useState("");

  useEffect(() => {
    const urlToken = readUrlToken(queryToken);
    setToken(urlToken);
    if (!urlToken) setTokenStatus("invalid");
  }, [queryToken]);

  const [tokenStatus, setTokenStatus] = useState<"verifying" | "valid" | "invalid">("verifying");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const strength = getStrength(password);

  useEffect(() => {
    if (!token) {
      // The token is read from the URL fragment in an earlier effect; only
      // settle on "invalid" once that read has happened (same commit phase).
      return;
    }
    setTokenStatus("verifying");
    api.auth
      .verifyResetToken(token)
      .then((r) => setTokenStatus(r.valid ? "valid" : "invalid"))
      .catch(() => setTokenStatus("invalid"));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setErrorMsg(t("auth.passwordsMismatch"));
      return;
    }
    setStatus("loading");
    setErrorMsg("");
    try {
      await api.auth.resetPassword({ token, password });
      setStatus("done");
    } catch (err) {
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : t("auth.resetFailure"));
    }
  };

  if (tokenStatus === "verifying") {
    return (
      <div className="flex flex-col items-center gap-4 py-8" role="status">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-strong border-t-transparent" aria-hidden />
        <p className="text-sm text-muted">{t("auth.resetVerifying")}</p>
      </div>
    );
  }

  if (tokenStatus === "invalid") {
    return (
      <div className="space-y-4 animate-fade-in text-center">
        <div className="rounded-md border border-bad/30 bg-bad/10 p-6">
          <CircleX className="mx-auto mb-3 h-8 w-8 text-bad" aria-hidden />
          <p className="font-semibold text-fg">{t("auth.resetInvalidTitle")}</p>
          <p className="mt-1.5 text-sm text-muted">{t("auth.resetInvalidBody")}</p>
        </div>
        <Link href="/forgot-password">
          <Button className="w-full h-10">{t("auth.resetRequestNew")}</Button>
        </Link>
        <Link href="/login" className="block text-sm text-muted hover:text-fg">
          {t("auth.totpBack")}
        </Link>
      </div>
    );
  }

  if (status === "done") {
    return (
      <div className="space-y-4 animate-fade-in text-center">
        <div className="rounded-md border border-good/30 bg-good/10 p-6">
          <CircleCheck className="mx-auto mb-3 h-8 w-8 text-good" aria-hidden />
          <p className="font-semibold text-fg">{t("auth.resetUpdatedTitle")}</p>
          <p className="mt-1.5 text-sm text-muted">{t("auth.resetUpdatedBody")}</p>
        </div>
        <Button className="w-full h-10" onClick={() => router.replace("/login")}>
          {t("auth.resetContinue")}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {/* Password */}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">{t("auth.resetNewPassword")}</span>
        <div className="relative">
          <input
            type={showPw ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
            minLength={8}
            aria-label={t("auth.resetNewPassword")}
            className="h-10 w-full rounded-md border border-line bg-raised/50 px-3 pr-14 text-sm text-fg placeholder:text-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPw(!showPw)}
            aria-label={t(showPw ? "auth.hidePassword" : "auth.showPassword")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-fg text-xs cursor-pointer"
          >
            {showPw ? t("auth.resetHide") : t("auth.resetShow")}
          </button>
        </div>
        {password && (
          <div className="space-y-1 animate-fade-in">
            <div className="flex gap-1" aria-hidden>
              {[1, 2, 3, 4, 5].map((s) => (
                <div key={s} className={cn("h-1 flex-1 rounded-full transition-all", strength.score >= s ? strength.color : "bg-line")} />
              ))}
            </div>
            {strength.labelKey && <p className="text-xs text-muted">{t(strength.labelKey)}</p>}
          </div>
        )}
      </label>

      {/* Confirm */}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium text-muted">{t("auth.resetConfirmLabel")}</span>
        <input
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
          aria-label={t("auth.resetConfirmLabel")}
          className={cn(
            "h-10 w-full rounded-md border bg-raised/50 px-3 text-sm text-fg placeholder:text-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong",
            confirm && confirm !== password ? "border-bad focus-visible:ring-bad" : "border-line",
          )}
        />
        {confirm && confirm !== password && <span className="text-xs text-bad">{t("auth.passwordsMismatch")}</span>}
      </label>

      {errorMsg && (
        <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
          {errorMsg}
        </p>
      )}

      <Button
        type="submit"
        className="h-11 w-full"
        disabled={status === "loading" || !password || password !== confirm || strength.score < 2}
      >
        {status === "loading" ? t("auth.resetUpdating") : t("auth.resetTitle")}
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-6">
      <div className="w-full max-w-sm space-y-8 animate-fade-in">
        <div>
          <Link
            href="/login"
            className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t("auth.totpBack")}
          </Link>
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-md bg-accent/15 text-accent-strong">
            <KeyRound className="h-5 w-5" aria-hidden />
          </div>
          <h1 className="text-2xl font-semibold text-fg">{t("auth.resetTitle")}</h1>
          <p className="mt-1.5 text-sm text-muted">{t("auth.resetSubtitle")}</p>
        </div>

        <Suspense
          fallback={
            <div className="flex justify-center py-8" role="status">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-strong border-t-transparent" aria-hidden />
            </div>
          }
        >
          <ResetPasswordForm />
        </Suspense>
      </div>
    </div>
  );
}
