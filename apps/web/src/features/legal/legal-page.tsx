"use client";

import { Card, buttonClass } from "@my-day/ui";
import Link from "next/link";
import { pageTitleClass } from "@/components/page-head";
import { PublicPage } from "@/components/public-page";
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
    <PublicPage home>
      <div className="mx-auto w-full max-w-[860px] px-3 pb-8 pt-2 md:px-6 md:pb-12 md:pt-4">
        <Card className="px-5 py-6 text-[15.5px] leading-[1.65] text-fg-2 md:rounded-xl md:px-14 md:py-12 md:text-[15px]">
          <h1 className={`${pageTitleClass} text-fg md:text-[28px]`}>{doc.title}</h1>
          <p className="mt-1.5 text-[13px] text-muted">{doc.updatedLabel}</p>
          <p className="mt-6">{doc.intro}</p>

          {doc.sections.map((section) => (
            <section key={section.title} className="mt-8">
              <h2 className="text-lg font-semibold leading-snug tracking-[-0.01em] text-fg md:text-[17px]">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mt-2.5">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-2.5 list-disc space-y-1.5 pl-5 marker:text-muted">
                  {section.bullets.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <nav className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <Link href="/" className={buttonClass({ variant: "outline", size: "sm" })}>
              {doc.back}
            </Link>
            <Link href={kind === "privacy" ? "/terms" : "/privacy"} className={buttonClass({ variant: "ghost", size: "sm" })}>
              {t(kind === "privacy" ? "settings.termsOfUse" : "settings.privacyPolicy")}
            </Link>
          </nav>
        </Card>
      </div>
    </PublicPage>
  );
}
