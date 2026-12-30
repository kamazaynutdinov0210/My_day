"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_LOCALE, LOCALES, LOCALE_COOKIE, MESSAGES, dateLocaleOf, htmlLangOf,
  type Locale, type MessageKey,
} from "./messages";

export { LOCALES, LOCALE_COOKIE, isLocale, type Locale, type MessageKey } from "./messages";
export type { Messages } from "./messages";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translate;
  /** BCP-47 tag; show dates with `formatDate` from "@/lib/time". */
  dateLocale: string;
  locales: typeof LOCALES;
};

const FORM_INDEX: Partial<Record<Intl.LDMLPluralRule, number>> = { one: 0, few: 1, many: 2 };

function pluralForm(locale: Locale, count: number, forms: string[]): string {
  const index = FORM_INDEX[new Intl.PluralRules(dateLocaleOf(locale)).select(count)] ?? 1;
  return forms[Math.min(index, forms.length - 1)] ?? "";
}

function translate(locale: Locale, key: MessageKey, params?: Record<string, string | number>): string {
  const template = MESSAGES[locale]?.[key] ?? MESSAGES[DEFAULT_LOCALE][key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)(?::([^}]*))?\}/g, (_, name: string, forms?: string) =>
    forms ? pluralForm(locale, Number(params[name]), forms.split("|")) : String(params[name] ?? `{${name}}`),
  );
}

/** A text outside of React, in the language the page is shown in. */
export function pageText(key: MessageKey): string {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang;
  return translate(LOCALES.find((l) => l.htmlLang === lang)?.code ?? DEFAULT_LOCALE, key);
}

function createValue(locale: Locale): I18nValue {
  return { locale, setLocale: () => {}, t: (key, params) => translate(locale, key, params), dateLocale: dateLocaleOf(locale), locales: LOCALES };
}

// Used when a component renders outside the provider (tests, isolated stories):
// the default locale keeps the previous Russian copy working.
const I18nContext = createContext<I18nValue>(createValue(DEFAULT_LOCALE));

export function I18nProvider({ initialLocale, children }: { initialLocale?: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale ?? DEFAULT_LOCALE);

  useEffect(() => {
    document.documentElement.lang = htmlLangOf(locale);
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    // Persisted in a cookie so the server can render <html lang> on the next request.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  const value = useMemo<I18nValue>(
    () => ({ locale, setLocale, t: (key, params) => translate(locale, key, params), dateLocale: dateLocaleOf(locale), locales: LOCALES }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
