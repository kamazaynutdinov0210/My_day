"use client";

import { ApiError } from "@my-day/api-client";
import { Button, Card, StateMessage, cn } from "@my-day/ui";
import { ArrowLeft, CalendarDays, ListChecks, TrendingUp, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { pageTitleClass } from "@/components/page-head";
import { PublicPage } from "@/components/public-page";
import { useI18n, type MessageKey } from "@/lib/i18n";

export const isEmail = (text: string) => /^\S+@\S+\.\S+$/.test(text.trim());

/** The server answered and does not accept what was sent; anything else went wrong on the way. */
export const isRefusal = (error: unknown) => error instanceof ApiError && [400, 401, 404].includes(error.status);

/** A link or a small button on the background, tall enough for a finger. */
export const quietLinkClass =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2 font-medium text-accent-strong underline-offset-4 hover:underline md:min-h-8";

const FEATURES: [LucideIcon, MessageKey][] = [
  [ListChecks, "auth.featureTasks"],
  [CalendarDays, "auth.featureCalendar"],
  [TrendingUp, "auth.featureAnalytics"],
];

/**
 * Sign-in, new password and email confirmation: one panel on the moving background. `below` is the way elsewhere.
 * With `welcome` a wide window also shows what the app is, next to the panel. A new `title` brings a new panel, a new
 * `step` new content in the same one.
 */
export function AuthFrame({
  title,
  note,
  below,
  welcome,
  step,
  children,
}: {
  title: string;
  note?: string;
  below: ReactNode;
  welcome?: boolean;
  step?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <PublicPage>
      <div className="flex flex-1 flex-col">
        <div
          className={cn(
            "mx-auto grid w-full flex-1 content-center px-4 py-4 md:px-8 md:py-8",
            welcome ? "max-w-[1120px] items-center lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-20" : "max-w-[484px]",
          )}
        >
          {welcome && (
            <div data-rise className="on-scene hidden max-w-[460px] lg:block">
              <span data-sun="on" aria-hidden className="mb-10 block h-32 w-32" />
              <p className="text-balance text-[32px] font-semibold leading-[1.18] tracking-[-0.025em] text-fg">{t("auth.tagline")}</p>
              <ul className="mt-8 flex flex-col gap-3.5 text-[15px]">
                {FEATURES.map(([Icon, label]) => (
                  <li key={label} className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] text-accent-strong" aria-hidden />
                    {t(label)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mx-auto w-full max-w-[420px]">
            <Card key={title} className="px-5 py-6 md:rounded-xl md:px-8 md:py-8">
              <h1 className={pageTitleClass}>{title}</h1>
              {note && <p className="mt-1.5 text-[15px] text-muted md:text-sm">{note}</p>}
              <div key={step} data-rise className="mt-6">
                {children}
              </div>
            </Card>
            <div className="on-scene mt-3 flex flex-wrap items-center justify-center text-[15px] md:text-sm">{below}</div>
          </div>
        </div>
        <footer className="on-scene flex flex-wrap items-center justify-center gap-x-4 px-4 pb-3 text-center text-[13px]">
          <span>{t("auth.copyright", { year: new Date().getFullYear() })}</span>
          <span className="flex flex-wrap justify-center gap-x-2">
            <Link href="/privacy" className={quietLinkClass}>
              {t("settings.privacyPolicy")}
            </Link>
            <Link href="/terms" className={quietLinkClass}>
              {t("settings.termsOfUse")}
            </Link>
          </span>
        </footer>
      </div>
    </PublicPage>
  );
}

export function BackToSignIn() {
  const { t } = useI18n();
  return (
    <Link href="/login" className={quietLinkClass}>
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("auth.totpBack")}
    </Link>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-bad md:text-[13px]">
      {children}
    </p>
  );
}

/** The link from an email could not be checked. That is not the link's fault. */
export function LinkProblem({ query }: { query: { error: Error | null; refetch: () => unknown } }) {
  const { t } = useI18n();
  return (
    <StateMessage
      align="center"
      tone="error"
      title={query.error?.message ?? ""}
      action={
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t("common.retry")}
        </Button>
      }
    />
  );
}

/** The person hears and sees at once what has to be corrected. */
export function goToMistake(form: HTMLFormElement) {
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
