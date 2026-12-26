"use client";

import { ApiError } from "@my-day/api-client";
import { isTotpChallenge, type AuthLoginResult, type AuthRegisterResult, type TotpChallengeResult } from "@my-day/types";
import { Button, cn } from "@my-day/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { api } from "@/lib/api";
import { getDesktopBridge } from "@/lib/desktop";
import { useI18n, type MessageKey } from "@/lib/i18n";

const GIS_SRC = "https://accounts.google.com/gsi/client";

type GoogleAccounts = {
  accounts?: {
    id?: {
      initialize: (options: { client_id: string; callback: (r: { credential: string }) => void }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, string>) => void;
    };
  };
};

/* ─── Password strength ───────────────────────────────── */
function strengthKey(pw: string): { score: number; label: MessageKey | null; color: string } {
  if (!pw) return { score: 0, label: null, color: "" };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score, label: "auth.strengthVeryWeak", color: "bg-bad" };
  if (score === 2) return { score, label: "auth.strengthWeak", color: "bg-bad/70" };
  if (score === 3) return { score, label: "auth.strengthFair", color: "bg-warn" };
  if (score === 4) return { score, label: "auth.strengthStrong", color: "bg-good/80" };
  return { score, label: "auth.strengthVeryStrong", color: "bg-good" };
}

/* ─── HelpTooltip ─────────────────────────────────────── */
function HelpTooltip({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="relative inline-flex">
      <button
        ref={ref}
        type="button"
        aria-label={t("auth.help")}
        onClick={() => setOpen(!open)}
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-control text-[10px] text-muted transition-colors hover:border-accent-strong hover:text-accent-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-strong"
      >
        ?
      </button>
      {open && (
        <div className="absolute bottom-6 left-1/2 z-50 w-56 -translate-x-1/2 rounded-md border border-line bg-elevated p-3 text-xs text-fg animate-fade-in tooltip-arrow">
          {text}
        </div>
      )}
    </div>
  );
}

/* ─── Google G SVG ────────────────────────────────────── */
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

/* ─── Field ───────────────────────────────────────────── */
function Field({
  label, type, value, onChange, autoComplete, error, hint, showToggle, ariaLabel,
}: {
  label: string; type: string; value: string;
  onChange: (v: string) => void;
  autoComplete?: string; error?: string; hint?: string; showToggle?: boolean;
  /** Accessible name when the visible label is rendered outside the field. */
  ariaLabel?: string;
}) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const inputType = showToggle ? (show ? "text" : "password") : type;
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {label && <span className="font-medium text-muted">{label}</span>}
      <div className="relative">
        <input
          className={cn(
            "h-10 w-full rounded-md border bg-input px-3 text-sm text-fg placeholder:text-muted",
            "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong",
            error ? "border-bad focus-visible:ring-bad" : "border-control hover:border-muted",
            showToggle && "pr-10",
          )}
          type={inputType}
          value={value}
          autoComplete={autoComplete}
          required
          aria-invalid={Boolean(error)}
          aria-label={label ? undefined : ariaLabel}
          onChange={(e) => onChange(e.target.value)}
        />
        {showToggle && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow(!show)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
            aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
          >
            {show ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        )}
      </div>
      {error && <span className="text-xs text-bad">{error}</span>}
      {hint && !error && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

/* ─── Main page ───────────────────────────────────────── */
type Mode = "login" | "register";
type GisStatus = "loading" | "ready" | "unavailable";

export default function LoginPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [agreed, setAgreed] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [gis, setGis] = useState<GisStatus>("loading");
  const [registeredNotice, setRegisteredNotice] = useState(false);
  const [challenge, setChallenge] = useState<TotpChallengeResult | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const strength = strengthKey(form.password);
  // Offline desktop builds have no mail delivery: the neutral "check your
  // inbox" copy would be a dead end there, so desktop switches straight back
  // to the sign-in form with a truthful local-account notice instead.
  const isDesktop = getDesktopBridge() !== null;

  // Password/Google success either completes sign-in or (for 2FA accounts)
  // hands over a short-lived challenge: no session exists until step two.
  const handleAuthResult = useCallback(
    (result: AuthLoginResult) => {
      if (isTotpChallenge(result)) {
        setChallenge(result);
        setTotpCode("");
        return;
      }
      qc.setQueryData(["me"], result.user);
      router.replace("/");
    },
    [qc, router],
  );

  const auth = useMutation<AuthLoginResult | AuthRegisterResult, Error, void>({
    mutationFn: () =>
      mode === "login"
        ? api.auth.login({ email: form.email, password: form.password })
        : api.auth.register({
            name: form.name,
            email: form.email,
            password: form.password,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
    onSuccess: (result) => {
      if (mode === "register") {
        // Registration never reveals whether the email was taken and never
        // starts a session (batch 4) — always show the same neutral notice.
        void (result as AuthRegisterResult);
        setRegisteredNotice(true);
        if (isDesktop) setMode("login");
        return;
      }
      handleAuthResult(result as AuthLoginResult);
    },
  });

  const totp = useMutation({
    mutationFn: () =>
      api.auth.loginTotp({
        challengeId: challenge!.challengeId,
        challengeToken: challenge!.challengeToken,
        code: totpCode.trim(),
      }),
    onSuccess: ({ user }) => {
      qc.setQueryData(["me"], user);
      router.replace("/");
    },
  });

  const err = auth.error instanceof ApiError ? auth.error : null;
  const totpErr = totp.error instanceof ApiError ? totp.error : null;

  /* ── Google Identity Services ────────────────────── */
  // The GIS script is injected on demand; /login used to render it with JSX while
  // the effect below ran immediately, so `window.google` was usually still undefined
  // and the button never appeared.
  const handleCredential = useCallback(async ({ credential }: { credential: string }) => {
    setGoogleLoading(true);
    setGoogleError(null);
    try {
      const result = await api.auth.google({ credential });
      handleAuthResult(result);
    } catch (e) {
      setGoogleError(e instanceof Error ? e.message : t("auth.googleFailed"));
    } finally {
      setGoogleLoading(false);
    }
  }, [handleAuthResult, t]);

  useEffect(() => {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId) {
      setGis("unavailable");
      return;
    }

    let cancelled = false;
    const init = () => {
      if (cancelled) return;
      const id = (window as unknown as { google?: GoogleAccounts }).google?.accounts?.id;
      if (!id) {
        setGis("unavailable");
        return;
      }
      id.initialize({ client_id: clientId, callback: handleCredential });
      if (googleBtnRef.current) {
        id.renderButton(googleBtnRef.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          width: "100%",
        });
      }
      setGis("ready");
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", init);
      init(); // Already loaded: the load event will not fire again.
      return () => { cancelled = true; existing.removeEventListener("load", init); };
    }

    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", init);
    script.addEventListener("error", () => { if (!cancelled) setGis("unavailable"); });
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.removeEventListener("load", init);
    };
  }, [handleCredential]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (challenge) {
      totp.mutate();
      return;
    }
    if (mode === "register" && form.password !== form.confirm) return;
    if (mode === "register" && !agreed) return;
    auth.mutate();
  };

  const switchMode = (m: Mode) => {
    auth.reset();
    totp.reset();
    setRegisteredNotice(false);
    setChallenge(null);
    setGoogleError(null);
    setForm({ name: "", email: "", password: "", confirm: "" });
    setMode(m);
  };

  return (
    <div className="flex min-h-screen bg-bg">
      {/* Left decorative panel — hidden on mobile */}
      <div className="hidden flex-col justify-between border-r border-line bg-card p-12 lg:flex lg:w-[45%]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-accent/15 text-accent-strong">
            ◈
          </div>
          <span className="text-lg font-semibold tracking-tight">My Day</span>
        </div>

        <div className="space-y-6">
          <blockquote className="text-2xl font-light leading-relaxed text-muted">
            {t("auth.tagline")}
          </blockquote>
          <div className="grid grid-cols-3 gap-4 pt-4">
            {[
              { icon: "✓", label: t("auth.featureTasks") },
              { icon: "▦", label: t("auth.featureCalendar") },
              { icon: "▲", label: t("auth.featureAnalytics") },
            ].map((f) => (
              <div key={f.label} className="rounded-md border border-line bg-elevated/40 p-4 text-center">
                <div className="mb-2 text-2xl text-accent-strong">{f.icon}</div>
                <p className="text-xs text-muted">{f.label}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted">
          {t("auth.copyright", { year: new Date().getFullYear() })}
        </p>
      </div>

      {/* Right auth panel */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-6 py-12">
        <div className="absolute right-6 top-6">
          <LanguageSwitcher />
        </div>

        <div className="w-full max-w-sm space-y-8 animate-fade-in">
          {/* Title */}
          <div>
            <div className="mb-2 flex items-center gap-2 lg:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/15 text-accent-strong text-sm">◈</div>
              <span className="font-semibold">My Day</span>
            </div>
            <h1 className="text-2xl font-semibold text-fg">
              {challenge
                ? t("auth.totpTitle")
                : mode === "login"
                ? t("auth.welcomeBack")
                : t("auth.createAccountTitle")}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {challenge
                ? t("auth.totpSubtitle")
                : mode === "login"
                ? t("auth.signInSubtitle")
                : t("auth.registerSubtitle")}
            </p>
          </div>

          {/* Second-factor step (V2-05) */}
          {challenge && (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <Field
                label={t("auth.totpCode")}
                type="text"
                value={totpCode}
                onChange={setTotpCode}
                autoComplete="one-time-code"
              />
              {totpErr && (
                <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                  {totpErr.message}
                </p>
              )}
              <Button type="submit" className="h-11 w-full" disabled={totp.isPending || totpCode.trim().length < 6}>
                {totp.isPending ? t("auth.pleaseWait") : t("auth.totpVerify")}
              </Button>
              <button
                type="button"
                className="w-full text-center text-xs text-muted transition-colors hover:text-accent-strong"
                onClick={() => {
                  setChallenge(null);
                  setTotpCode("");
                  totp.reset();
                }}
              >
                {t("auth.totpBack")}
              </button>
            </form>
          )}

          {!challenge && (
          <>
          {/* Google button */}
          <div className="space-y-3">
            {gis === "unavailable" ? (
              <button
                type="button"
                disabled
                className="flex h-11 w-full items-center justify-center gap-3 rounded-md border border-control bg-elevated/50 text-sm font-medium text-muted opacity-60"
              >
                <GoogleIcon />
                {t("auth.googleUnavailable")}
              </button>
            ) : (
              <>
                {googleLoading && (
                  <span className="block text-center text-sm text-muted">{t("auth.googleSigningIn")}</span>
                )}
                {/* Rendered by Google Identity Services */}
                <div ref={googleBtnRef} className="w-full" />
              </>
            )}

            {googleError && (
              <p role="alert" className="text-xs text-bad">{googleError}</p>
            )}
          </div>

          {/* Divider */}
          <div className="relative flex items-center gap-3">
            <div className="flex-1 border-t border-line" />
            <span className="text-xs text-muted">{t("auth.orEmail")}</span>
            <div className="flex-1 border-t border-line" />
          </div>

          {/* Email form */}
          <form onSubmit={submit} className="space-y-4" noValidate>
            {mode === "register" && (
              <Field
                label={t("auth.fullName")}
                type="text"
                value={form.name}
                onChange={(v) => setForm({ ...form, name: v })}
                autoComplete="name"
                error={err?.fieldError("name")}
              />
            )}

            <Field
              label={t("auth.email")}
              type="email"
              value={form.email}
              onChange={(v) => setForm({ ...form, email: v })}
              autoComplete="email"
              error={err?.fieldError("email")}
            />

            <div className="space-y-1.5">
              <div className="flex items-center">
                <span className="text-sm font-medium text-muted">{t("auth.password")}</span>
                <HelpTooltip text={t("auth.passwordHelp")} />
              </div>
              <div className="relative">
                <Field
                  label=""
                  type="password"
                  ariaLabel={t("auth.password")}
                  value={form.password}
                  onChange={(v) => setForm({ ...form, password: v })}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  error={err?.fieldError("password")}
                  showToggle
                />
              </div>
              {/* Strength bar (register only) */}
              {mode === "register" && form.password && strength.label && (
                <div className="space-y-1 animate-fade-in">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <div
                        key={s}
                        className={cn(
                          "h-1 flex-1 rounded-full transition-all",
                          strength.score >= s ? strength.color : "bg-line",
                        )}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-muted">{t(strength.label)}</p>
                </div>
              )}
            </div>

            {mode === "register" && (
              <Field
                label={t("auth.confirmPassword")}
                type="password"
                value={form.confirm}
                onChange={(v) => setForm({ ...form, confirm: v })}
                autoComplete="new-password"
                error={
                  form.confirm && form.confirm !== form.password
                    ? t("auth.passwordsMismatch")
                    : undefined
                }
                showToggle
              />
            )}

            {/* Neutral post-registration notice (§4: no email enumeration) */}
            {registeredNotice && (
              <p role="status" className="rounded-md bg-good/10 px-3 py-2 text-sm text-good">
                {isDesktop ? t("auth.registerDesktopNotice") : t("auth.registerCheckInbox")}
              </p>
            )}

            {/* Global error */}
            {err && !err.details.length && (
              <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">
                {err.message}
              </p>
            )}

            {/* Forgot password (login) */}
            {mode === "login" && (
              <div className="flex justify-end">
                <Link
                  href="/forgot-password"
                  className="text-xs text-muted transition-colors hover:text-accent-strong"
                >
                  {t("auth.forgot")}
                </Link>
              </div>
            )}

            {/* Terms (register) */}
            {mode === "register" && (
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-control accent-accent"
                  required
                />
                <span>
                  {t("auth.agreePrefix")}{" "}
                  <Link
                    href="/terms"
                    onClick={(e) => e.stopPropagation()}
                    className="cursor-pointer text-accent-strong hover:underline"
                  >
                    {t("auth.terms")}
                  </Link>
                  {" "}{t("auth.and")}{" "}
                  <Link
                    href="/privacy"
                    onClick={(e) => e.stopPropagation()}
                    className="cursor-pointer text-accent-strong hover:underline"
                  >
                    {t("auth.privacy")}
                  </Link>
                </span>
              </label>
            )}

            <Button
              type="submit"
              className="h-11 w-full"
              disabled={
                auth.isPending ||
                (mode === "register" && (!agreed || (Boolean(form.confirm) && form.confirm !== form.password)))
              }
            >
              {auth.isPending
                ? t("auth.pleaseWait")
                : mode === "login"
                ? t("auth.signIn")
                : t("auth.createAccount")}
            </Button>
          </form>
          </>
          )}

          {/* Switch mode */}
          <p className="text-center text-sm text-muted">
            {mode === "login" ? (
              <>
                {t("auth.noAccount")}{" "}
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  className="font-medium text-accent-strong hover:underline"
                >
                  {t("auth.signUp")}
                </button>
              </>
            ) : (
              <>
                {t("auth.haveAccount")}{" "}
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="font-medium text-accent-strong hover:underline"
                >
                  {t("auth.signIn")}
                </button>
              </>
            )}
          </p>

          <div className="flex items-center justify-center gap-3 text-xs text-muted">
            <Link href="/privacy" className="transition-colors hover:text-accent-strong hover:underline">
              {t("settings.privacyPolicy")}
            </Link>
            <span aria-hidden>·</span>
            <Link href="/terms" className="transition-colors hover:text-accent-strong hover:underline">
              {t("settings.termsOfUse")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
