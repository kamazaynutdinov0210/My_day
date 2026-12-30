"use client";

import { Card, CardTitle, Switch } from "@my-day/ui";
import { ACCENT_CHOICES, ACCENT_KEY, AccentDot } from "@/components/account-menu";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useUi, type Theme } from "@/stores/ui";

const THEME_CHOICES: [Theme, MessageKey][] = [
  ["midnight", "settings.themeMidnight"],
  ["cream", "settings.themeCream"],
  ["graphite", "settings.themeGraphite"],
  ["mist", "settings.themeMist"],
  ["porcelain", "settings.themePorcelain"],
];

export function AppearancePart() {
  const { t } = useI18n();
  const { theme, setTheme, accent, setAccent, sceneMoves, setSceneMoves } = useUi();

  return (
    <>
      <Card>
        <CardTitle>{t("settings.themeLabel")}</CardTitle>
        <p className="text-[13px] leading-normal text-muted">{t("settings.themeHint")}</p>
        <div role="group" aria-label={t("settings.themeLabel")} className="-mx-1.5 mt-3 grid grid-cols-3 gap-1 lg:grid-cols-5 lg:gap-2">
          {THEME_CHOICES.map(([choice, name]) => (
            <button
              key={choice}
              type="button"
              aria-pressed={theme === choice}
              onClick={() => setTheme(choice)}
              className="cursor-pointer rounded-[16px] border-2 border-transparent p-[5px] text-left transition-colors hover:border-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong aria-pressed:border-accent-strong"
            >
              {/* The tokens resolve on the preview itself, so it shows the real colours of its theme. */}
              <span aria-hidden data-theme={choice} data-accent={accent === "none" ? undefined : accent} className="block h-[66px] rounded-[11px] border border-line bg-bg p-3">
                <span className="block h-full rounded-[8px] bg-card p-[9px]">
                  <span className="block h-1.5 w-[46%] rounded-full bg-accent" />
                </span>
              </span>
              <span className="block truncate px-1 pb-0.5 pt-1.5 text-[13px] font-medium">{t(name)}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle>{t("settings.accentLabel")}</CardTitle>
        <p className="text-[13px] leading-normal text-muted">{t("settings.accentHint")}</p>
        <div role="group" aria-label={t("settings.accentLabel")} className="-mx-1.5 mt-2 flex flex-wrap max-md:justify-between">
          {ACCENT_CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={accent === choice}
              aria-label={t(ACCENT_KEY[choice])}
              title={t(ACCENT_KEY[choice])}
              onClick={() => setAccent(choice)}
              className="group grid h-11 w-11 cursor-pointer place-items-center rounded-full md:h-[46px] md:w-[46px]"
            >
              <span className="rounded-full border-2 border-transparent p-[3px] transition-colors group-hover:border-control group-aria-pressed:border-accent-strong">
                <AccentDot accent={choice} className="h-7 w-7 md:h-8 md:w-8" />
              </span>
            </button>
          ))}
        </div>
      </Card>

      <Card className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <CardTitle>{t("settings.sceneTitle")}</CardTitle>
          <p className="text-[13px] leading-normal text-muted">{t("settings.sceneHint")}</p>
        </div>
        <Switch label={t("settings.sceneTitle")} checked={sceneMoves} onChange={setSceneMoves} />
      </Card>
    </>
  );
}
