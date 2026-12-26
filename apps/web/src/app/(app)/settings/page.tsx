"use client";

import { Button, StateMessage, cn } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatDate } from "@/lib/time";
import { disablePush, enablePush, isPushSupported } from "@/lib/push";
import { LanguageSwitcher } from "@/components/language-switcher";
import { GoogleSudo } from "@/components/google-sudo";
import { DesktopSettings } from "@/components/desktop-settings";
import { ACCENTS, THEMES, useUi, type Accent, type Theme } from "@/stores/ui";

const TIMEZONES =
  typeof Intl !== "undefined" && "supportedValuesOf" in Intl
    ? Intl.supportedValuesOf("timeZone")
    : ["Asia/Tashkent", "UTC", "Europe/London", "America/New_York"];

const THEME_MSG: Record<Theme, MessageKey> = {
  cream: "settings.themeCream",
  midnight: "settings.themeMidnight",
  mist: "settings.themeMist",
  porcelain: "settings.themePorcelain",
  graphite: "settings.themeGraphite",
};

const ACCENT_MSG: Record<Accent, MessageKey> = {
  none: "settings.accentDefault",
  sage: "settings.accentSage",
  lavender: "settings.accentLavender",
  ocean: "settings.accentOcean",
  terracotta: "settings.accentTerracotta",
  amber: "settings.accentAmber",
  rose: "settings.accentRose",
};

const ACCENT_HEX: Record<Exclude<Accent, "none">, string> = {
  sage: "#89977C",
  lavender: "#A99AB8",
  ocean: "#6685A0",
  terracotta: "#B98268",
  amber: "#C3A46F",
  rose: "#C39B91",
};

const THEME_SWATCH: Record<Theme, { bg: string; card: string }> = {
  cream: { bg: "#F8F1E2", card: "#FFFCF4" },
  midnight: { bg: "#0D0C0A", card: "#191814" },
  mist: { bg: "#E9EFF0", card: "#FFFFFF" },
  porcelain: { bg: "#F5F6F7", card: "#FFFFFF" },
  graphite: { bg: "#17191D", card: "#22252A" },
};

export default function SettingsPage() {
  const qc = useQueryClient();
  const { t, dateLocale } = useI18n();
  const { theme, setTheme, accent, setAccent } = useUi();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: api.users.sessions });

  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("Asia/Tashkent");
  const [saved, setSaved] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me.data) return;
    setName(me.data.name);
    setTimezone(me.data.timezone);
  }, [me.data]);

  const update = useMutation({
    mutationFn: () => api.users.updateMe({ name: name.trim(), timezone }),
    onSuccess: () => {
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ["me"] });
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (e: Error) => setError(e.message),
  });

  const changePassword = useMutation({
    mutationFn: () => api.users.changePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (e: Error) => setError(e.message),
  });

  const totpStatus = useQuery({ queryKey: ["totp-status"], queryFn: api.auth.totpStatus });
  const [setupData, setSetupData] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [setupPassword, setSetupPassword] = useState("");

  const setupTotp = useMutation({
    // Enabling 2FA is a sensitive action: step-up (sudo) first when a
    // password is available (password accounts). Google-only accounts sudo
    // via the Google button above (fresh session sudo also satisfies it).
    mutationFn: async () => {
      if (setupPassword) await api.auth.sudo({ password: setupPassword });
      return api.auth.setupTotp();
    },
    onSuccess: (data) => {
      setSetupData(data);
      setBackupCodes(null);
      setSetupCode("");
    },
    onError: (e: Error) => setError(e.message),
  });

  const confirmTotp = useMutation({
    mutationFn: () => api.auth.confirmTotp({ code: setupCode.trim() }),
    onSuccess: (data) => {
      setBackupCodes(data.backupCodes);
      setSetupData(null);
      setSetupCode("");
      void qc.invalidateQueries({ queryKey: ["totp-status"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const disableTotp = useMutation({
    mutationFn: async () => {
      if (disablePassword) await api.auth.sudo({ password: disablePassword });
      return api.auth.disableTotp({
        code: disableCode.trim(),
        ...(disablePassword ? { password: disablePassword } : {}),
      });
    },
    onSuccess: () => {
      setDisableCode("");
      setDisablePassword("");
      void qc.invalidateQueries({ queryKey: ["totp-status"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const revokeSession = useMutation({
    mutationFn: (id: string) => api.users.revokeSession(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const revokeOthers = useMutation({
    mutationFn: api.users.revokeOtherSessions,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const deleteAccount = useMutation({
    mutationFn: async () => {
      if (deletePassword) await api.auth.sudo({ password: deletePassword });
      return api.users.deleteMe(deletePassword ? { password: deletePassword } : { confirm: "DELETE" as const });
    },
    onSuccess: () => {
      window.location.href = "/login";
    },
    onError: (e: Error) => setError(e.message),
  });

  const [pushSupported, setPushSupported] = useState(false);
  useEffect(() => {
    setPushSupported(isPushSupported());
  }, []);

  const pushSubscriptions = useQuery({
    queryKey: ["push-subscriptions"],
    queryFn: api.push.subscriptions,
    enabled: pushSupported,
  });

  const enablePushMut = useMutation({
    mutationFn: enablePush,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["push-subscriptions"] }),
    onError: (e: Error) => setError(e.message),
  });

  const disablePushMut = useMutation({
    mutationFn: disablePush,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["push-subscriptions"] }),
    onError: (e: Error) => setError(e.message),
  });

  const exportData = useMutation({
    mutationFn: api.users.exportData,
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "my-day-export.json";
      link.click();
      URL.revokeObjectURL(url);
    },
  });

  const timezoneOptions = useMemo(() => TIMEZONES, []);

  if (me.isError) {
    return <StateMessage tone="error" title={t("shell.profileLoadFailed")} hint={me.error.message} />;
  }

  return (
    <div className="animate-fade-in mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <h1 className="text-3xl font-semibold tracking-tight">{t("nav.settings")}</h1>

      {error && <StateMessage tone="error" title={t("settings.pageSomethingWrong")} hint={error} />}
      {saved && <p className="text-sm text-good">{t("settings.pageSaved")}</p>}

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.profileTitle")}</h2>
        <label className="block text-sm">
          <span className="text-muted">{t("settings.nameLabel")}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted">{t("settings.timezoneLabel")}</span>
          <input
            list="timezone-options"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
          />
          <datalist id="timezone-options">
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </label>
        <div className="flex items-center justify-between gap-2">
          <LanguageSwitcher />
          <Button onClick={() => update.mutate()} disabled={update.isPending || !name.trim()}>
            {update.isPending ? t("settings.saving") : t("settings.saveProfile")}
          </Button>
        </div>
      </section>

      <section className="rounded-lg border border-line bg-card p-4 space-y-4">
        <h2 className="font-medium">{t("settings.appearanceTitle")}</h2>
        <div>
          <p id="theme-picker-label" className="text-sm text-muted">{t("settings.themeLabel")}</p>
          <div role="group" aria-labelledby="theme-picker-label" className="mt-2 flex flex-wrap gap-1.5">
            {THEMES.map((option) => {
              const selected = theme === option;
              const sw = THEME_SWATCH[option];
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTheme(option)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs transition-colors",
                    selected
                      ? "border-accent-strong bg-card text-fg shadow-[inset_0_0_0_1px_rgb(var(--accent-strong))]"
                      : "border-control bg-card text-fg-2 hover:bg-hover hover:text-fg",
                  )}
                >
                  <span
                    aria-hidden
                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-control"
                    style={{ background: `linear-gradient(135deg, ${sw.bg} 0 50%, ${sw.card} 50% 100%)` }}
                  />
                  {t(THEME_MSG[option])}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <p id="accent-picker-label" className="text-sm text-muted">{t("settings.accentLabel")}</p>
          <div role="group" aria-labelledby="accent-picker-label" className="mt-2 flex flex-wrap gap-1.5">
            {(["none", ...ACCENTS] as Accent[]).map((option) => {
              const selected = accent === option;
              const label = t(ACCENT_MSG[option]);
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  aria-label={label}
                  title={label}
                  onClick={() => setAccent(option)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-2.5 text-xs transition-colors",
                    selected
                      ? "border-fg bg-card text-fg shadow-[inset_0_0_0_1px_rgb(var(--fg))]"
                      : "border-control bg-card text-fg-2 hover:bg-hover hover:text-fg",
                  )}
                >
                  <span
                    aria-hidden
                    className="h-4 w-4 shrink-0 rounded-full border border-control"
                    style={{ background: option === "none" ? "rgb(var(--accent))" : ACCENT_HEX[option] }}
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.changePasswordTitle")}</h2>
        <input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder={t("settings.currentPassword")}
          aria-label={t("settings.currentPassword")}
          autoComplete="current-password"
          className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
        />
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder={t("settings.newPassword")}
          aria-label={t("settings.newPasswordAria")}
          autoComplete="new-password"
          className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
        />
        <Button
          onClick={() => changePassword.mutate()}
          disabled={changePassword.isPending || currentPassword.length === 0 || newPassword.length < 10}
        >
          {changePassword.isPending ? t("settings.changing") : t("settings.changePassword")}
        </Button>
      </section>

      <GoogleSudo />

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.totpTitle")}</h2>
        {totpStatus.isPending ? (
          <p className="text-sm text-muted">{t("settings.loading")}</p>
        ) : totpStatus.data?.enabled ? (
          <>
            <p className="text-sm text-good">{t("settings.totpEnabledNote")}</p>
            <input
              type="password"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              placeholder={t("settings.totpDisablePasswordPlaceholder")}
              aria-label={t("settings.totpDisablePasswordAria")}
              autoComplete="current-password"
              className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
            />
            <input
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
              placeholder={t("settings.totpCodePlaceholder")}
              aria-label={t("settings.totpCodeAria")}
              autoComplete="one-time-code"
              className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
            />
            <Button
              variant="outline"
              onClick={() => disableTotp.mutate()}
              disabled={disableTotp.isPending || disableCode.trim().length < 6}
            >
              {disableTotp.isPending ? t("settings.disabling") : t("settings.disableTotp")}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">{t("settings.totpOptionalNote")}</p>
            {!setupData && (
              <>
                <input
                  type="password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder={t("settings.totpSetupPasswordPlaceholder")}
                  aria-label={t("settings.totpSetupPasswordAria")}
                  autoComplete="current-password"
                  className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
                />
                <Button variant="outline" onClick={() => setupTotp.mutate()} disabled={setupTotp.isPending}>
                  {setupTotp.isPending ? t("settings.preparing") : t("settings.startSetup")}
                </Button>
              </>
            )}
            {setupData && (
              <>
                <p className="text-sm text-muted">{t("settings.totpSetupHint")}</p>
                <p className="break-all rounded-md bg-input px-3 py-2 font-mono text-xs">{setupData.secret}</p>
                <p className="break-all rounded-md bg-input px-3 py-2 font-mono text-[11px] text-muted">{setupData.otpauthUri}</p>
                <input
                  value={setupCode}
                  onChange={(e) => setSetupCode(e.target.value)}
                  placeholder={t("settings.totpShortCodePlaceholder")}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
                />
                <Button onClick={() => confirmTotp.mutate()} disabled={confirmTotp.isPending || setupCode.trim().length < 6}>
                  {confirmTotp.isPending ? t("settings.confirming") : t("settings.confirmEnable")}
                </Button>
              </>
            )}
            {backupCodes && (
              <div className="space-y-2 rounded-md border border-warn/40 bg-input p-3">
                <p className="text-sm font-medium">{t("settings.backupCodesTitle")}</p>
                <p className="text-xs text-muted">{t("settings.backupCodesHint")}</p>
                <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
                  {backupCodes.map((code) => (
                    <li key={code}>{code}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">{t("settings.sessionsTitle")}</h2>
          <Button variant="outline" size="sm" onClick={() => revokeOthers.mutate()} disabled={revokeOthers.isPending}>
            {t("settings.signOutOtherSessions")}
          </Button>
        </div>
        {sessions.isPending && <p className="text-sm text-muted">{t("settings.loading")}</p>}
        <ul className="space-y-2 text-sm">
          {(sessions.data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-muted">
                {s.userAgent ?? t("settings.unknownDevice")} ·{" "}
                {formatDate(s.createdAt, dateLocale, { dateStyle: "medium", timeStyle: "short" })}
                {s.current ? t("settings.thisDevice") : ""}
              </span>
              {!s.current && (
                <button type="button" className="inline-flex min-h-6 cursor-pointer items-center text-xs text-bad hover:underline" onClick={() => revokeSession.mutate(s.id)}>
                  {t("settings.revoke")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.dataTitle")}</h2>
        <p className="text-sm text-muted">{t("settings.dataHint")}</p>
        <Button variant="outline" onClick={() => exportData.mutate()} disabled={exportData.isPending}>
          {exportData.isPending ? t("settings.preparing") : t("settings.exportData")}
        </Button>
      </section>

      <DesktopSettings />

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.pushTitle")}</h2>
        {!pushSupported ? (
          <p className="text-sm text-muted">{t("settings.pushUnsupported")}</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              {t("settings.pushIntro")}{" "}
              {(pushSubscriptions.data?.length ?? 0) > 0 ? t("settings.pushEnabledNote") : t("settings.pushDisabledNote")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => enablePushMut.mutate()} disabled={enablePushMut.isPending}>
                {enablePushMut.isPending ? t("settings.enabling") : t("settings.enablePush")}
              </Button>
              <Button
                variant="outline"
                onClick={() => disablePushMut.mutate()}
                disabled={disablePushMut.isPending || (pushSubscriptions.data?.length ?? 0) === 0}
              >
                {disablePushMut.isPending ? t("settings.disablingPush") : t("settings.disablePush")}
              </Button>
            </div>
          </>
        )}
      </section>

      <section className="rounded-lg border border-line bg-card p-4 space-y-3">
        <h2 className="font-medium">{t("settings.legalTitle")}</h2>
        <p className="text-sm text-muted">{t("settings.legalHint")}</p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/privacy"
            className="inline-flex h-9 items-center rounded-md border border-control px-3 text-sm transition-colors hover:border-accent-strong hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          >
            {t("settings.privacyPolicy")}
          </Link>
          <Link
            href="/terms"
            className="inline-flex h-9 items-center rounded-md border border-control px-3 text-sm transition-colors hover:border-accent-strong hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          >
            {t("settings.termsOfUse")}
          </Link>
        </div>
      </section>

      <section className="rounded-lg border border-bad/40 bg-card p-4 space-y-3">
        <h2 className="font-medium text-bad">{t("settings.deleteTitle")}</h2>
        <p className="text-sm text-muted">{t("settings.deleteHint")}</p>
        <input
          type="password"
          value={deletePassword}
          onChange={(e) => setDeletePassword(e.target.value)}
          placeholder={t("settings.deletePasswordPlaceholder")}
          aria-label={t("settings.deletePasswordAria")}
          className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
        />
        <input
          value={deleteConfirm}
          onChange={(e) => setDeleteConfirm(e.target.value)}
          placeholder={t("settings.deleteConfirmPlaceholder")}
          className="h-10 w-full rounded-md border border-control bg-input px-3 text-sm"
        />
        <Button
          variant="outline"
          onClick={() => {
            setError(null);
            deleteAccount.mutate();
          }}
          disabled={deleteAccount.isPending || (deletePassword.length === 0 && deleteConfirm !== "DELETE")}
        >
          {deleteAccount.isPending ? t("settings.deleting") : t("settings.deleteAccount")}
        </Button>
      </section>
    </div>
  );
}
