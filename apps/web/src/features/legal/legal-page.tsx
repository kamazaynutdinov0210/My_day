"use client";

import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useI18n } from "@/lib/i18n";
import { LEGAL, type LegalKind } from "@/lib/legal";

/**
 * Public Privacy Policy / Terms page. Reachable from the login screen and
 * Settings without an account; language follows the normal in-app switcher.
 */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const { t, locale } = useI18n();
  const doc = LEGAL[kind][locale] ?? LEGAL[kind].ru;

  return (
    <main className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-5 py-4 md:px-8">
          <Link href="/" className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong">
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-sm text-accent-strong">◈</span>
            <span className="font-semibold tracking-tight">My Day</span>
          </Link>
          <LanguageSwitcher />
        </div>
      </header>

      <article className="mx-auto w-full max-w-3xl px-5 py-10 md:px-8">
        <h1 className="text-3xl font-semibold tracking-tight">{doc.title}</h1>
        <p className="mt-1 text-xs text-muted">{doc.updatedLabel}</p>
        <p className="mt-5 text-sm leading-relaxed text-muted">{doc.intro}</p>

        <div className="mt-8 space-y-7">
          {doc.sections.map((section) => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-lg font-semibold">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="text-sm leading-relaxed text-muted">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-muted">
                  {section.bullets.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <nav className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-6 text-sm">
          <Link
            href={kind === "privacy" ? "/terms" : "/privacy"}
            className="rounded-md text-accent-strong underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          >
            {kind === "privacy" ? t("settings.termsOfUse") : t("settings.privacyPolicy")}
          </Link>
          <Link
            href="/"
            className="ml-auto inline-flex h-9 items-center rounded-md border border-line px-3 text-sm transition-colors hover:border-accent-strong hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-strong"
          >
            {doc.back}
          </Link>
        </nav>
      </article>
    </main>
  );
}
