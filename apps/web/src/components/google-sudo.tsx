"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const GIS_SRC = "https://accounts.google.com/gsi/client";

type GoogleAccounts = {
  accounts?: {
    id?: {
      initialize: (options: { client_id: string; callback: (r: { credential: string }) => void }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, string>) => void;
    };
  };
};

/**
 * Step-up ("sudo", V2-09) via a fresh Google credential — for Google-only
 * accounts that have no password to confirm with in Settings. On success
 * the session is sudo-fresh for 10 minutes (server-side), which unlocks
 * 2FA setup/disable and account deletion below.
 */
export function GoogleSudo({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const btnRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<boolean>(Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID));

  const handleCredential = useCallback(
    async ({ credential }: { credential: string }) => {
      setStatus("working");
      setError(null);
      try {
        await api.auth.sudo({ credential });
        setStatus("done");
        onDone?.();
      } catch (e) {
        setStatus("error");
        setError(e instanceof Error ? e.message : t("auth.googleFailed"));
      }
    },
    [onDone, t],
  );

  useEffect(() => {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) return;

    let cancelled = false;
    const init = () => {
      if (cancelled) return;
      const id = (window as unknown as { google?: GoogleAccounts }).google?.accounts?.id;
      if (!id) {
        setAvailable(false);
        return;
      }
      id.initialize({ client_id: clientId, callback: handleCredential });
      if (btnRef.current) {
        id.renderButton(btnRef.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          text: "signin_with",
          shape: "rectangular",
          width: "100%",
        });
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", init);
      init();
      return () => {
        cancelled = true;
        existing.removeEventListener("load", init);
      };
    }

    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", init);
    script.addEventListener("error", () => {
      if (!cancelled) setAvailable(false);
    });
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.removeEventListener("load", init);
    };
  }, [handleCredential]);

  if (!available) return null;

  return (
    <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
      <h2 className="font-medium">{t("settings.sudoGoogleTitle")}</h2>
      <p className="text-sm text-muted">{t("settings.sudoGoogleHint")}</p>
      <div ref={btnRef} className="w-full" />
      {status === "working" && <p className="text-sm text-muted">{t("auth.pleaseWait")}</p>}
      {status === "done" && (
        <p role="status" className="text-sm text-good">
          {t("settings.sudoDone")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
    </section>
  );
}
