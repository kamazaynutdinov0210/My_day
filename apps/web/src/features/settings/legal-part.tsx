"use client";

import { buttonClass } from "@my-day/ui";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { Panel, Row } from "./row";

export function LegalPart() {
  const { t } = useI18n();
  const page = (href: string, title: string, note: string) => (
    <Row title={title} note={note}>
      <Link href={href} aria-label={`${t("settings.legalOpen")}: ${title}`} className={buttonClass({ variant: "outline", size: "sm" })}>
        {t("settings.legalOpen")}
      </Link>
    </Row>
  );
  return (
    <Panel title={t("settings.legalTitle")} isPart>
      {page("/privacy", t("settings.privacyPolicy"), t("settings.privacyHint"))}
      {page("/terms", t("settings.termsOfUse"), t("settings.termsHint"))}
    </Panel>
  );
}
