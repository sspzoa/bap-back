import { describe, expect, spyOn, test } from "bun:test";
import { createHorangProvider } from "@/providers/horang";
import type { HorangArticle } from "@/providers/horang/scrape";
import { runHorangRefresh } from "@/providers/horang/service";
import { extractWeeklyMenu } from "@/providers/shared/ocr";
import { parseLocalDate } from "@/utils/date";

const articles: HorangArticle[] = [
  { logNo: "3", title: "다음 주", weekStart: "2027-01-04", weekEnd: "2027-01-05" },
  { logNo: "2", title: "이번 주", weekStart: "2026-12-30", weekEnd: "2027-01-01" },
  { logNo: "1", title: "지난 주", weekStart: "2026-12-21", weekEnd: "2026-12-25" },
];

function setup() {
  const { db } = createHorangProvider();
  const save = spyOn(db, "saveMeals").mockResolvedValue(0);
  const reads: string[] = [];
  const options = {
    now: parseLocalDate("2026-12-31"),
    fetchList: async () => articles,
    readMenu: async (article: HorangArticle, dates: string[]) => {
      reads.push(article.logNo);
      return new Map(dates.map((date) => [date, []]));
    },
  };
  return { db, save, reads, options };
}

describe("runHorangRefresh", () => {
  test("refreshes each matching post once and stores explicit closures", async () => {
    const { db, save, reads, options } = setup();
    await runHorangRefresh(db, "all", options);
    expect(reads).toEqual(["2", "3"]);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls.map(([entries]) => entries.size)).toEqual([3, 2]);
    expect(save.mock.calls[0][0].get("2027-01-01")).toEqual({ meals: [] });
  });

  test("does not request page two for complete weekday coverage", async () => {
    const { db, options } = setup();
    const pages: number[] = [];
    await runHorangRefresh(db, "all", {
      ...options,
      fetchList: async (page) => {
        pages.push(page);
        return [
          { ...articles[1], weekStart: "2026-12-28" },
          { ...articles[0], weekEnd: "2027-01-08" },
        ];
      },
    });
    expect(pages).toEqual([1]);
  });

  test("fills gaps from page two without overwriting a newer partial post or processing a duplicate", async () => {
    const { db, options, reads, save } = setup();
    const pages: number[] = [];
    const revision = { ...articles[1], logNo: "10", weekStart: "2026-12-30", weekEnd: "2026-12-30" };
    await runHorangRefresh(db, "all", {
      ...options,
      fetchList: async (page) => {
        pages.push(page);
        return page === 1 ? [revision, articles[0]] : [articles[1], revision];
      },
    });
    expect(pages).toEqual([1, 2]);
    expect(reads).toEqual(["10", "2", "3"]);
    expect(save.mock.calls.map(([entries]) => [...entries.keys()])).toEqual([
      ["2026-12-30"],
      ["2026-12-31", "2027-01-01"],
      ["2027-01-04", "2027-01-05"],
    ]);
  });

  test("an older image cannot write a day whose newer revision failed", async () => {
    const { db, options, save } = setup();
    const revision = { ...articles[1], logNo: "11", weekStart: "2026-12-31", weekEnd: "2026-12-31" };
    await runHorangRefresh(db, "all", {
      ...options,
      fetchList: async () => [articles[1], revision],
      readMenu: (article, dates) => {
        if (article.logNo === revision.logNo) throw new Error("invalid image");
        return options.readMenu(article, dates);
      },
    });
    expect(save.mock.calls.flatMap(([entries]) => [...entries.keys()])).toEqual(["2026-12-30", "2027-01-01"]);
  });

  test("today does not refresh a post outside its operating dates", async () => {
    const { db, reads, options } = setup();
    await runHorangRefresh(db, "today", { ...options, now: parseLocalDate("2027-01-02") });
    expect(reads).toEqual([]);
  });

  test("never overwrites stored meals when the image is absent or OCR dates do not match", async () => {
    const { db, save, options } = setup();
    await runHorangRefresh(db, "today", { ...options, readMenu: (_, dates) => extractWeeklyMenu(db, null, dates, []) });
    await runHorangRefresh(db, "today", {
      ...options,
      readMenu: async (article, dates) => {
        const week = await options.readMenu(article, dates);
        week.delete("2026-12-31");
        week.set("2027-01-02", []);
        return week;
      },
    });
    expect(save).not.toHaveBeenCalled();
  });

  test("skips an incomplete result but still refreshes the next week", async () => {
    const { db, save, options } = setup();
    await runHorangRefresh(db, "all", {
      ...options,
      readMenu: async (article, dates) => {
        const week = await options.readMenu(article, dates);
        week.delete("2027-01-01");
        return week;
      },
    });
    expect(save.mock.calls.flatMap(([entries]) => [...entries.keys()])).toEqual(["2027-01-04", "2027-01-05"]);
  });
});
