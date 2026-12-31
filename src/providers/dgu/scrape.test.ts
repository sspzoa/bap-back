import { describe, expect, test } from "bun:test";
import { type DflexArticle, enumerateWeekdays, findArticleForDate, parseWeekRange } from "./scrape";

function article(weekStart: string, weekEnd: string, seq = 1): DflexArticle {
  return { seq, title: `${weekStart} ~ ${weekEnd}`, weekStart, weekEnd };
}

describe("parseWeekRange", () => {
  test.each([
    ["2026.12.07. ~ 2026.12.11.", "2026-12-07", "2026-12-11"],
    ["2026-12-14 ~ 2026-12-18", "2026-12-14", "2026-12-18"],
    ["2026-12-28 ~ 2027-01-01", "2026-12-28", "2027-01-01"],
    [" 2027-01-04~2027-01-08 ", "2027-01-04", "2027-01-08"],
  ])("parses the D-Flex board range [%s]", (range, weekStart, weekEnd) => {
    const title = `동국대학교 경영관 D-Flex 식당 주간식단표[${range}]`;
    expect(parseWeekRange(title)).toEqual({ weekStart, weekEnd });
  });

  test.each([
    "D-Flex 공지 [2026-12-14]",
    "[2026-12-14 ~ 2026-12-32]",
    "[2026-12-18 ~ 2026-12-14]",
    "[2026-12-14 ~ 2027-12-18]",
  ])("ignores invalid weekly menus: %s", (title) => {
    expect(parseWeekRange(title)).toBeNull();
  });
});

describe("findArticleForDate", () => {
  const week = article("2026-08-17", "2026-08-21");

  test("matches Monday–Saturday of the operating week", () => {
    expect(findArticleForDate([week], "2026-08-17")?.seq).toBe(1);
    expect(findArticleForDate([week], "2026-08-20")?.seq).toBe(1);
    expect(findArticleForDate([week], "2026-08-22")?.seq).toBe(1);
  });

  test("does not match the previous Sunday", () => {
    expect(findArticleForDate([week], "2026-08-16")).toBeNull();
  });
});

describe("enumerateWeekdays", () => {
  test("includes both ends", () => {
    expect(enumerateWeekdays("2026-08-17", "2026-08-21")).toEqual([
      "2026-08-17",
      "2026-08-18",
      "2026-08-19",
      "2026-08-20",
      "2026-08-21",
    ]);
  });
});
