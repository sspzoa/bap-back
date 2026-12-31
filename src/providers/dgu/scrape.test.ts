import { describe, expect, test } from "bun:test";
import type { DonggukArticle } from "@/providers/shared/scrapeDongguk";
import { articlesByWeek } from "@/providers/shared/weeklyRefresh";
import { weekMonday } from "@/utils/date";
import { parseArticleList, parseWeekRange } from "./scrape";

function article(weekStart: string, weekEnd: string, seq = 1): DonggukArticle {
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
    "[2026-12-18 ~ 2026-12-21]",
    "[2026-12-14 ~ 2027-12-18]",
  ])("ignores invalid weekly menus: %s", (title) => {
    expect(parseWeekRange(title)).toBeNull();
  });
});

describe("articlesByWeek", () => {
  const week = article("2026-08-17", "2026-08-21");
  const weeks = articlesByWeek([week]);

  test("matches Monday–Saturday of the operating week", () => {
    expect(weeks.get(weekMonday("2026-08-17"))?.seq).toBe(1);
    expect(weeks.get(weekMonday("2026-08-20"))?.seq).toBe(1);
    expect(weeks.get(weekMonday("2026-08-22"))?.seq).toBe(1);
  });

  test("does not match the previous Sunday", () => {
    expect(weeks.get(weekMonday("2026-08-16"))).toBeUndefined();
  });
});

test("D-Flex board keeps valid menu links once and ignores other posts", () => {
  const title = "동국대학교 경영관 주간식단표[2026-12-14 ~ 2026-12-18]";
  const link = (seq: string, text: string) =>
    `<li><a onclick="goDetail(${seq})"><span class="tit">${text}</span></a></li>`;
  const html = `<ul class="board_list">${link("7", title)}${link("7", title)}${link("8", "공지")}${link("x", title)}</ul>`;
  expect(parseArticleList(html)).toEqual([{ seq: 7, title, weekStart: "2026-12-14", weekEnd: "2026-12-18" }]);
});
