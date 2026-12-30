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
      className={cn("h-11 cursor-pointer rounded-full border border-control bg-input px-4 text-base text-fg md:h-[38px] md:px-3.5 md:text-[13px]", className)}
    >
      {locales.map((l) => (
        <option key={l.code} value={l.code}>{l.label}</option>
      ))}
    </select>
  );
}
