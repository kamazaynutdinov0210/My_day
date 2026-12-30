"use client";

import { Card, buttonClass, cn } from "@my-day/ui";
import { ArrowLeft, Bell, ChevronRight, HardDrive, Palette, Scale, ShieldCheck, Sparkles, Trash2, User, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ComponentType } from "react";
import { PageHead, pageTitleClass } from "@/components/page-head";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useMedia } from "@/lib/use-media";
import { AppearancePart } from "./appearance-part";
import { AssistantPart } from "./assistant-part";
import { DataPart } from "./data-part";
import { DeletePart } from "./delete-part";
import { LegalPart } from "./legal-part";
import { NotificationsPart } from "./notifications-part";
import { ProfilePart } from "./profile-part";
import { SecurityPart } from "./security-part";

interface Part {
  id: string;
  label: MessageKey;
  icon: LucideIcon;
  body: ComponentType;
}

const PARTS: [Part, ...Part[]] = [
  { id: "profile", label: "settings.profileTitle", icon: User, body: ProfilePart },
  { id: "appearance", label: "settings.appearanceTitle", icon: Palette, body: AppearancePart },
  { id: "notifications", label: "nav.notifications", icon: Bell, body: NotificationsPart },
  { id: "security", label: "settings.securityTitle", icon: ShieldCheck, body: SecurityPart },
  { id: "data", label: "settings.dataPart", icon: HardDrive, body: DataPart },
  { id: "assistant", label: "settings.assistantPart", icon: Sparkles, body: AssistantPart },
  { id: "legal", label: "settings.legalTitle", icon: Scale, body: LegalPart },
  { id: "delete", label: "settings.deleteTitle", icon: Trash2, body: DeletePart },
];
const hrefOf = (part: Part) => `/settings?part=${part.id}`;
const isDanger = (part: Part) => part.id === "delete";

/** Desktop: the parts on the left, the picked one beside them. Phone: a list of parts, each opens as a page of its own. */
export function SettingsPage() {
  const { t } = useI18n();
  const wide = useMedia("(min-width: 768px)");
  const asked = useSearchParams().get("part");
  const part = PARTS.find((p) => p.id === asked) ?? (wide ? PARTS[0] : null);

  if (!part)
    return (
      <div key="parts">
        <PageHead title={t("nav.settings")} />
        <Card className="py-0">
          <nav aria-label={t("nav.settings")}>
            {PARTS.map((p) => (
              <Link
                key={p.id}
                href={hrefOf(p)}
                className={cn("flex min-h-14 items-center gap-3.5 border-line text-[15px] font-medium [&+&]:border-t", isDanger(p) && "text-bad")}
              >
                <p.icon className={cn("h-5 w-5 shrink-0", !isDanger(p) && "text-muted")} strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1 py-2">{t(p.label)}</span>
                <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted" aria-hidden />
              </Link>
            ))}
          </nav>
        </Card>
      </div>
    );

  const body = (
    <div key={part.id} className="flex min-w-0 flex-col gap-3 md:gap-4">
      <part.body />
    </div>
  );

  if (!wide)
    return (
      <div key={`part-${part.id}`}>
        <div data-rise className="mb-3.5 flex min-h-11 items-center gap-1">
          <Link href="/settings" aria-label={t("settings.back")} title={t("settings.back")} className={cn(buttonClass({ variant: "ghost", size: "icon" }), "-ml-2.5 text-fg")}>
            <ArrowLeft className="h-[22px] w-[22px]" aria-hidden />
          </Link>
          <h1 className={cn(pageTitleClass, "min-w-0")}>{t(part.label)}</h1>
        </div>
        {body}
      </div>
    );

  return (
    <div key="wide">
      <PageHead title={t("nav.settings")} />
      <div className="grid max-w-[900px] grid-cols-[210px_minmax(0,1fr)] items-start gap-7">
        <nav aria-label={t("nav.settings")} data-pick data-glide className="sticky top-16 flex flex-col gap-0.5">
          {PARTS.map((p) => (
            <Link
              key={p.id}
              href={hrefOf(p)}
              scroll={false}
              data-item
              data-rise
              aria-current={p === part ? "page" : undefined}
              className={cn(
                "relative flex min-h-[38px] items-center rounded-md px-[11px] py-1.5 text-[13.5px] leading-snug transition-colors duration-200 aria-[current=page]:font-medium [@media(pointer:coarse)]:min-h-11",
                isDanger(p) ? "text-bad" : "on-scene hover:text-fg aria-[current=page]:text-fg",
              )}
            >
              {t(p.label)}
            </Link>
          ))}
        </nav>
        {body}
      </div>
    </div>
  );
}
