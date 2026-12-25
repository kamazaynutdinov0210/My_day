import { describe, expect, it } from "vitest";
import { I18nProvider, useI18n } from "./index";
import { DEFAULT_LOCALE, LOCALES, MESSAGES, dateLocaleOf, htmlLangOf, isLocale } from "./messages";
import { render, screen } from "@testing-library/react";

function Probe() {
  const { t, locale, dateLocale } = useI18n();
  return (
    <p>
      {locale}|{dateLocale}|{t("tasks.found", { count: 3 })}|{t("dashboard.calendarToday", { duration: "1 ч" })}
    </p>
  );
}

describe("i18n", () => {
  it("ships the same keys for every locale", () => {
    const expected = Object.keys(MESSAGES[DEFAULT_LOCALE]).sort();
    for (const { code } of LOCALES) expect(Object.keys(MESSAGES[code]).sort()).toEqual(expected);
  });

  it("validates locale codes and maps metadata", () => {
    expect(isLocale("ru")).toBe(true);
    expect(isLocale("uz")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(htmlLangOf("uz")).toBe("uz");
    expect(dateLocaleOf("en")).toBe("en-US");
  });

  it("interpolates message parameters in the selected locale", () => {
    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText("en|en-US|Found: 3|Scheduled today: 1 ч")).toBeTruthy();
  });

  it("falls back to Russian when rendered outside the provider", () => {
    render(<Probe />);
    expect(screen.getByText("ru|ru-RU|Найдено: 3|В календаре на сегодня: 1 ч")).toBeTruthy();
  });

  it("picks the plural form for the number", () => {
    const Plans = ({ count }: { count: number }) => <p>{useI18n().t("plans.countsLine", { count, done: 0 })}</p>;
    render(<>{[1, 3, 11, 21].map((count) => <Plans key={count} count={count} />)}</>);
    for (const text of ["1 план", "3 плана", "11 планов", "21 план"]) {
      expect(screen.getByText(`${text} · выполнено: 0`)).toBeTruthy();
    }
    render(<I18nProvider initialLocale="en"><Plans count={1} /><Plans count={2} /></I18nProvider>);
    expect(screen.getByText("1 plan · 0 done")).toBeTruthy();
    expect(screen.getByText("2 plans · 0 done")).toBeTruthy();
  });
});
