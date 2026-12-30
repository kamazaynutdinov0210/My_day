import { describe, expect, it } from "vitest";
import { viewTitle } from "./labels";
import { listDays, monthGridDays, weekDaysOf, type CalendarView } from "./range";

const daysOf = { day: (d: string) => [d], week: weekDaysOf, month: monthGridDays, agenda: listDays };
const title = (view: CalendarView, day: string, locale: string, short = false) =>
  viewTitle({ view, day, days: daysOf[view](day), today: "2026-12-26", locale, short }).replace(/\s/g, " ");

describe("viewTitle", () => {
  it("names a day, a week, a month and a list in each language", () => {
    expect(["day", "week", "month", "agenda"].map((v) => title(v as CalendarView, "2026-12-26", "ru-RU"))).toEqual([
      "Суббота, 26 декабря",
      "21–27 декабря",
      "Декабрь 2026",
      "26 декабря – 24 января",
    ]);
    expect(title("week", "2026-12-26", "en-US")).toBe("December 21 – 27");
    expect(title("week", "2026-12-30", "uz-Latn-UZ")).toBe("28-dekabr – 3-yanvar");
    expect(title("day", "2026-12-26", "uz-Latn-UZ")).toBe("Shanba, 26-dekabr");
  });

  it("says the year only when it is another one", () => {
    expect(title("day", "2027-01-05", "ru-RU")).toBe("Вторник, 5 января 2027");
    expect(title("week", "2027-01-05", "ru-RU")).toBe("4–10 января 2027");
    expect(title("month", "2027-01-05", "ru-RU", true)).toBe("Янв. 2027");
    expect(title("month", "2026-12-05", "ru-RU", true)).toBe("Декабрь");
    expect(title("day", "2026-12-05", "en-US", true)).toBe("December");
    expect(title("agenda", "2026-12-26", "en-US", true)).toBe("December 26");
  });
});
