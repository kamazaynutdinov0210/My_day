"use client";

import { cn } from "@my-day/ui";
import { useI18n, type Locale } from "@/lib/i18n";

/** Select for switching the UI language; the choice is persisted in a cookie. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t, locales } = useI18n();
  return (
    <select
      aria-label={t("shell.language")}
      value={locale}
      onChange={(e) => setLocale(e.target.value as Locale)}
      className={cn(
        "h-8 rounded-md border border-control bg-elevated/60 px-2 text-xs text-muted",
        "transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong",
        className,
      )}
    >
      {locales.map((l) => (
        <option key={l.code} value={l.code}>{l.label}</option>
      ))}
    </select>
  );
}
