import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { useWhen } from "./use-when";

function when(iso: string, locale: "en" | "ru" | "uz" = "en", timezone = "Asia/Tashkent") {
  const client = new QueryClient();
  client.setQueryData(["me"], { id: "u1", timezone });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>{children}</I18nProvider>
    </QueryClientProvider>
  );
  // Intl separates "9:00" and "AM" with a narrow space.
  return renderHook(() => useWhen(), { wrapper }).result.current(iso).replace(/\s/g, " ");
}

describe("useWhen", () => {
  // 01:00 on December 27 in Tashkent, still the 26th in London.
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T20:00:00Z") }));
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("says yesterday, today and tomorrow by the person's own calendar", () => {
    expect(when("2026-12-26T18:59:00Z")).toBe("Yesterday, 11:59 PM");
    expect(when("2026-12-26T19:00:00Z")).toBe("Today, 12:00 AM");
    expect(when("2026-12-28T04:00:00Z")).toBe("Tomorrow, 9:00 AM");
    expect(when("2026-12-26T19:00:00Z", "en", "Europe/London")).toBe("Today, 7:00 PM");
  });

  it("names the day otherwise, and the year only when it is another one", () => {
    expect(when("2026-12-25T13:00:00Z")).toBe("Friday, December 25, 6:00 PM");
    expect(when("2027-01-04T07:00:00Z")).toBe("Monday, January 4, 2027, 12:00 PM");
  });

  it("is shorter on a phone", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 767px"), addEventListener() {}, removeEventListener() {} }));
    expect(when("2026-12-25T13:00:00Z")).toBe("Fri, Dec 25, 6:00 PM");
    expect(when("2027-01-04T07:00:00Z")).toBe("Mon, Jan 4, 2027, 12:00 PM");
    expect(when("2026-12-25T13:00:00Z", "ru")).toBe("Пт, 25 дек., 18:00");
    expect(when("2026-12-26T18:59:00Z")).toBe("Yesterday, 11:59 PM");
  });

  it("starts with a capital letter in every language", () => {
    expect(when("2026-12-25T13:00:00Z", "ru")).toBe("Пятница, 25 декабря, 18:00");
    expect(when("2026-12-26T13:00:00Z", "ru")).toBe("Вчера, 18:00");
    expect(when("2026-12-25T13:00:00Z", "uz")).toBe("Juma, 25-dekabr, 18:00");
  });
});
