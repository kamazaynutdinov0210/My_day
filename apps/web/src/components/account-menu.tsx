"use client";

import { DropdownMenu, cn, menuItemClass } from "@my-day/ui";
import { Check, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useMe, useSignOut } from "@/lib/use-session";
import { ACCENTS, useUi, type Accent } from "@/stores/ui";

export const ACCENT_CHOICES: Accent[] = ["none", ...ACCENTS];

export const ACCENT_KEY: Record<Accent, MessageKey> = {
  none: "settings.accentDefault",
  sage: "settings.accentSage",
  lavender: "settings.accentLavender",
  ocean: "settings.accentOcean",
  terracotta: "settings.accentTerracotta",
  amber: "settings.accentAmber",
  rose: "settings.accentRose",
};

/** A dot in the colour of an accent. The tokens resolve on the dot itself, so no colour is repeated here. */
export function AccentDot({ accent, className }: { accent: Accent; className?: string }) {
  const theme = useUi((s) => s.theme);
  return <span aria-hidden data-theme={theme} data-accent={accent === "none" ? undefined : accent} className={cn("block rounded-full bg-accent", className)} />;
}

/** The letter is a picture, not a text: it is drawn by CSS, so it never becomes part of a button's name. */
export function Avatar({ name, className }: { name?: string; className?: string }) {
  return (
    <span
      aria-hidden
      data-letter={name?.charAt(0).toUpperCase() ?? "U"}
      className={cn("grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-active text-[12.5px] font-semibold text-fg before:content-[attr(data-letter)]", className)}
    />
  );
}

/** The person at the foot of the sidebar: language, accent, settings and sign out. */
export function AccountMenu({ folded }: { folded: boolean }) {
  const { t, locale, setLocale, locales } = useI18n();
  const accent = useUi((s) => s.accent);
  const setAccent = useUi((s) => s.setAccent);
  const me = useMe();
  const signOut = useSignOut();

  return (
    <DropdownMenu
      triggerLabel={[t("shell.account"), me.data?.name].filter(Boolean).join(": ")}
      side="top"
      align="start"
      className="w-full"
      triggerClassName="h-11 w-full justify-start gap-[11px] px-[5px] hover:bg-hover"
      trigger={
        <>
          <Avatar name={me.data?.name} />
          <span className={cn("truncate text-[13.5px] font-medium transition-opacity duration-200 max-lg:opacity-0", folded && "opacity-0")}>{me.data?.name}</span>
        </>
      }
    >
      <div className="px-3 pb-2 pt-1.5">
        <p className="truncate text-sm font-medium">{me.data?.name}</p>
        <p className="truncate text-[12.5px] text-muted">{me.data?.email}</p>
      </div>
      <div role="group" aria-label={t("shell.language")} className="border-t border-line py-1.5">
        {locales.map((l) => (
          <button key={l.code} type="button" role="menuitemradio" aria-checked={locale === l.code} className={menuItemClass} onClick={() => setLocale(l.code)}>
            <span className="flex-1">{l.label}</span>
            {locale === l.code && <Check className="h-4 w-4 text-accent-strong" aria-hidden />}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("settings.accentLabel")} className="flex gap-1 border-t border-line px-1.5 py-2.5">
        {ACCENT_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            role="menuitemradio"
            aria-checked={accent === choice}
            aria-label={t(ACCENT_KEY[choice])}
            title={t(ACCENT_KEY[choice])}
            onClick={() => setAccent(choice)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-full border-2 border-transparent transition-colors hover:border-line aria-checked:border-accent-strong"
          >
            <AccentDot accent={choice} className="h-5 w-5" />
          </button>
        ))}
      </div>
      <div className="border-t border-line pt-1.5">
        <Link href="/settings" role="menuitem" className={menuItemClass}>
          <Settings className="h-4 w-4 text-muted" aria-hidden />
          {t("nav.settings")}
        </Link>
        <button type="button" role="menuitem" className={cn(menuItemClass, "text-bad")} disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          <LogOut className="h-4 w-4" aria-hidden />
          {signOut.isPending ? t("shell.signingOut") : t("shell.signOut")}
        </button>
      </div>
    </DropdownMenu>
  );
}
