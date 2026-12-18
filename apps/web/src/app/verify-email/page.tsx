"use client";

import { Button } from "@my-day/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { readUrlToken } from "@/lib/url-token";

function VerifyEmailForm() {
  const { t } = useI18n();
  const params = useSearchParams();
  const router = useRouter();
  const queryToken = params.get("token");
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const urlToken = readUrlToken(queryToken);
    setToken(urlToken);
    if (!urlToken) {
      setStatus("error");
      setMessage(t("auth.verifyMissingToken"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryToken]);

  useEffect(() => {
    if (!token) return;
    api.auth
      .verifyEmail(token)
      .then(() => {
        setStatus("success");
        setMessage(t("auth.verifySuccessMsg"));
      })
      .catch((e) => {
        setStatus("error");
        setMessage(e instanceof Error ? e.message : t("auth.verifyFailedMsg"));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (status === "verifying") {
    return (
      <div className="flex flex-col items-center gap-4 py-8" role="status">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-strong border-t-transparent" aria-hidden />
        <p className="text-sm text-muted">{t("auth.verifyVerifying")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-fade-in text-center">
      <div className={`rounded-md border p-6 ${status === "success" ? "border-good/30 bg-good/10" : "border-bad/30 bg-bad/10"}`}>
        <p className="font-semibold text-fg">{status === "success" ? t("auth.verifySuccessTitle") : t("auth.verifyFailedTitle")}</p>
        <p className="mt-1.5 text-sm text-muted">{message}</p>
      </div>
      <Button className="w-full h-10" onClick={() => router.replace("/login")}>
        {t("auth.resetContinue")}
      </Button>
      <Link href="/login" className="block text-sm text-muted hover:text-fg">
        {t("auth.totpBack")}
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-6">
      <div className="w-full max-w-sm space-y-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-semibold text-fg">{t("auth.verifyTitle")}</h1>
          <p className="mt-1.5 text-sm text-muted">{t("auth.verifySubtitle")}</p>
        </div>
        <Suspense
          fallback={
            <div className="flex justify-center py-8" role="status">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-strong border-t-transparent" aria-hidden />
            </div>
          }
        >
          <VerifyEmailForm />
        </Suspense>
      </div>
    </div>
  );
}
