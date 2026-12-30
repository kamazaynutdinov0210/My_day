"use client";

import { Card, Switch } from "@my-day/ui";
import { ChevronRight, LogOut, Search } from "lucide-react";
import Link from "next/link";
import { ACCENT_CHOICES, ACCENT_KEY, AccentDot, Avatar } from "@/components/account-menu";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NAV, NOTIFICATIONS, SETTINGS } from "@/components/nav";
import { PageHead } from "@/components/page-head";
import { useI18n } from "@/lib/i18n";
import { useMe, useSignOut, useUnreadCount } from "@/lib/use-session";
import { DARK_THEMES, useUi } from "@/stores/ui";

/** These have their own place in the phone's bottom bar. */
const IN_DOCK = ["/", "/tasks", "/calendar"];
const TILES = [...NAV.flat().filter((item) => !IN_DOCK.includes(item.href)), NOTIFICATIONS];

const ROW = "flex min-h-14 w-full items-center gap-3 border-t border-line text-left text-[15px]";

/** The phone's way to everything that is not in the bottom bar, and to the account. */
export default function MorePage() {
  const { t } = useI18n();
  const me = useMe();
  const unread = useUnreadCount();
  const signOut = useSignOut();
  const { theme, setTheme, accent, setAccent, setPaletteOpen } = useUi();

  return (
    <div className="flex flex-col gap-3">
      <PageHead title={t("shell.moreTitle")} className="mb-0" />
      <button
        type="button"
        data-rise
        onClick={() => setPaletteOpen(true)}
        className="flex h-12 cursor-pointer items-center gap-3 rounded-full border border-control bg-card px-5 text-left text-base text-muted"
      >
        <Search className="h-[18px] w-[18px]" aria-hidden />
        {t("shell.searchShort")}
      </button>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {TILES.map((item) => (
          <Link key={item.href} href={item.href} className="pane flex h-24 flex-col justify-between rounded-xl p-4 [transition:scale_0.3s_var(--ease)] active:scale-[0.985]">
            <span className="flex items-center justify-between">
              <item.icon className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden />
              {item === NOTIFICATIONS && unread > 0 && <span className="rounded-full bg-elevated px-2.5 text-[13px] font-medium leading-6">{unread}</span>}
            </span>
            <span className="truncate text-[15px] font-medium">{t(item.label)}</span>
          </Link>
        ))}
      </div>

      <Card className="py-0 md:py-0">
        <Link href="/settings" className={`${ROW} min-h-16 border-t-0`}>
          <Avatar name={me.data?.name} className="h-9 w-9 text-sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{me.data?.name}</span>
            <span className="block truncate text-[13px] text-muted">{me.data?.email}</span>
          </span>
          <ChevronRight className="h-[18px] w-[18px] text-muted" aria-hidden />
        </Link>
        <Link href={SETTINGS.href} className={ROW}>
          <span className="flex-1 font-medium">{t(SETTINGS.label)}</span>
          <ChevronRight className="h-[18px] w-[18px] text-muted" aria-hidden />
        </Link>
        <div className={ROW}>
          <span className="flex-1 font-medium">{t("shell.language")}</span>
          <LanguageSwitcher />
        </div>
        <div className={ROW}>
          <span className="flex-1 font-medium">{t("shell.darkTheme")}</span>
          <Switch label={t("shell.darkTheme")} checked={DARK_THEMES.includes(theme)} onChange={(dark) => setTheme(dark ? "midnight" : "cream")} />
        </div>
        <div className={`${ROW} flex-wrap gap-y-0 py-2`}>
          <span className="w-full font-medium">{t("settings.accentLabel")}</span>
          <div role="group" aria-label={t("settings.accentLabel")} className="-mx-2.5 flex flex-1 justify-between">
            {ACCENT_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={accent === choice}
                aria-label={t(ACCENT_KEY[choice])}
                onClick={() => setAccent(choice)}
                className="group grid h-11 w-11 cursor-pointer place-items-center"
              >
                <span className="rounded-full border-2 border-transparent p-[3px] group-aria-pressed:border-accent-strong">
                  <AccentDot accent={choice} className="h-6 w-6" />
                </span>
              </button>
            ))}
          </div>
        </div>
        <button type="button" disabled={signOut.isPending} onClick={() => signOut.mutate()} className={`${ROW} cursor-pointer font-medium text-bad`}>
          <LogOut className="h-[18px] w-[18px]" aria-hidden />
          {signOut.isPending ? t("shell.signingOut") : t("shell.signOut")}
        </button>
      </Card>
    </div>
  );
}
