import { describe, expect, it } from "vitest";
import { I18nProvider, useI18n } from "./index";
import { DEFAULT_LOCALE, LOCALES, MESSAGES, dateLocaleOf, htmlLangOf, isLocale } from "./messages";
import { render, screen } from "@testing-library/react";

function Probe() {
  const { t, locale, dateLocale } = useI18n();
  return (
    <p>
      {locale}|{dateLocale}|{t("tasks.found", { count: 3 })}|{t("dashboard.nowUntil", { title: "Йога", time: "10:00" })}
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
    expect(screen.getByText("en|en-US|Found: 3|Йога, until 10:00")).toBeTruthy();
  });

  it("falls back to Russian when rendered outside the provider", () => {
    render(<Probe />);
    expect(screen.getByText("ru|ru-RU|Найдено: 3|Йога, до 10:00")).toBeTruthy();
  });

  it("picks the plural form for the number", () => {
    const Tasks = ({ count }: { count: number }) => <p>{useI18n().t("analytics.tasksCount", { count })}</p>;
    render(<>{[1, 3, 11, 21].map((count) => <Tasks key={count} count={count} />)}</>);
    for (const text of ["1 задача", "3 задачи", "11 задач", "21 задача"]) expect(screen.getByText(text)).toBeTruthy();
    render(<I18nProvider initialLocale="en"><Tasks count={1} /><Tasks count={2} /></I18nProvider>);
    expect(screen.getByText("1 task")).toBeTruthy();
    expect(screen.getByText("2 tasks")).toBeTruthy();
  });
});
