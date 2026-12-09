"use client";

import { Button, StateMessage } from "@my-day/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { LanguageSwitcher } from "@/components/language-switcher";

const TIMEZONES =
  typeof Intl !== "undefined" && "supportedValuesOf" in Intl
    ? Intl.supportedValuesOf("timeZone")
    : ["Asia/Tashkent", "UTC", "Europe/London", "America/New_York"];

function applyTheme(theme: string) {
  const resolved =
    theme === "system"
      ? window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : theme;
  document.documentElement.dataset.theme = resolved;
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.auth.me });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: api.users.sessions });

  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("Asia/Tashkent");
  const [theme, setTheme] = useState("dark");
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
    setTheme(me.data.themePreference ?? "dark");
  }, [me.data]);

  const update = useMutation({
    mutationFn: () => api.users.updateMe({ name: name.trim(), timezone, themePreference: theme as never }),
    onSuccess: () => {
      setSaved(true);
      applyTheme(theme);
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

  const revokeSession = useMutation({
    mutationFn: (id: string) => api.users.revokeSession(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const revokeOthers = useMutation({
    mutationFn: api.users.revokeOtherSessions,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["sessions"] }),
  });

  const deleteAccount = useMutation({
    mutationFn: () =>
      api.users.deleteMe(
        deletePassword ? { password: deletePassword } : { confirm: "DELETE" as const },
      ),
    onSuccess: () => {
      window.location.href = "/login";
    },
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
    return <StateMessage tone="error" title="Failed to load profile" hint={me.error.message} />;
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-3xl font-semibold">Settings</h1>

      {error && <StateMessage tone="error" title="Something went wrong" hint={error} />}
      {saved && <p className="text-sm text-good">Saved.</p>}

      <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
        <h2 className="font-medium">Profile</h2>
        <label className="block text-sm">
          <span className="text-muted">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Time zone</span>
          <input
            list="timezone-options"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
          />
          <datalist id="timezone-options">
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </label>
        <label className="block text-sm">
          <span className="text-muted">Theme</span>
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </label>
        <div className="flex items-center justify-between gap-2">
          <LanguageSwitcher />
          <Button onClick={() => update.mutate()} disabled={update.isPending || !name.trim()}>
            {update.isPending ? "Saving…" : "Save profile"}
          </Button>
        </div>
      </section>

      <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
        <h2 className="font-medium">Change password</h2>
        <input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          placeholder="Current password"
          autoComplete="current-password"
          className="h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
        />
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="New password (10+ characters)"
          autoComplete="new-password"
          className="h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
        />
        <Button
          onClick={() => changePassword.mutate()}
          disabled={changePassword.isPending || currentPassword.length === 0 || newPassword.length < 10}
        >
          {changePassword.isPending ? "Changing…" : "Change password"}
        </Button>
      </section>

      <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Active sessions</h2>
          <Button variant="outline" size="sm" onClick={() => revokeOthers.mutate()} disabled={revokeOthers.isPending}>
            Sign out other sessions
          </Button>
        </div>
        {sessions.isPending && <p className="text-sm text-muted">Loading…</p>}
        <ul className="space-y-2 text-sm">
          {(sessions.data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-muted">
                {s.userAgent ?? "Unknown device"} · {new Date(s.createdAt).toLocaleString()}
                {s.current ? " · this device" : ""}
              </span>
              {!s.current && (
                <button
                  type="button"
                  className="text-xs text-bad hover:underline"
                  onClick={() => revokeSession.mutate(s.id)}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-line/50 bg-surface p-4 space-y-3">
        <h2 className="font-medium">Your data</h2>
        <p className="text-sm text-muted">
          Download a JSON copy of everything stored for your account. Credential material is never included.
        </p>
        <Button variant="outline" onClick={() => exportData.mutate()} disabled={exportData.isPending}>
          {exportData.isPending ? "Preparing…" : "Export my data"}
        </Button>
      </section>

      <section className="rounded-xl border border-bad/40 bg-surface p-4 space-y-3">
        <h2 className="font-medium text-bad">Delete account</h2>
        <p className="text-sm text-muted">
          This permanently deletes your account and all related data. Enter your password, or type DELETE for a
          Google-only account.
        </p>
        <input
          type="password"
          value={deletePassword}
          onChange={(e) => setDeletePassword(e.target.value)}
          placeholder="Password (if you have one)"
          className="h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
        />
        <input
          value={deleteConfirm}
          onChange={(e) => setDeleteConfirm(e.target.value)}
          placeholder="Type DELETE to confirm"
          className="h-10 w-full rounded-md border border-line bg-bg px-3 text-sm"
        />
        <Button
          variant="outline"
          onClick={() => {
            setError(null);
            deleteAccount.mutate();
          }}
          disabled={deleteAccount.isPending || (deletePassword.length === 0 && deleteConfirm !== "DELETE")}
        >
          {deleteAccount.isPending ? "Deleting…" : "Delete my account"}
        </Button>
      </section>
    </div>
  );
}
