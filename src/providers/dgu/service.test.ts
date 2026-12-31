import { describe, expect, test } from "bun:test";
import type { MongoDBService } from "@/core/mongodb";
import type { CornerMealSource } from "@/core/publicMenu";
import { parseWeekRange } from "@/providers/dgu/scrape";
import { runDguRefresh } from "@/providers/dgu/service";
import type { CornerDayMenu } from "@/providers/shared/provider";
import type { DonggukArticle } from "@/providers/shared/scrapeDongguk";
import { parseLocalDate } from "@/utils/date";

const articles: DonggukArticle[] = [
  "[2027-01-04 ~ 2027-01-08]",
  "[2026-12-28 ~ 2027-01-01]",
  "[2026-12-21 ~ 2026-12-25]",
  "[2026-12-14 ~ 2026-12-18]",
  "[2026.12.07. ~ 2026.12.11.]",
].map((title, seq) => ({ seq, title, ...parseWeekRange(title)! }));

function setup() {
  const docs = new Map<string, CornerDayMenu>();
  const reads: string[] = [];
  const pages: number[] = [];
  const writes: { dates: string[]; onlyMissing: boolean }[] = [];
  const db = {
    getStoredDates: async (dates: string[]) => new Set(dates.filter((date) => docs.has(date))),
    saveMeals: async (entries: Map<string, CornerDayMenu>, options: { onlyMissing: boolean }) => {
      writes.push({ dates: [...entries.keys()], onlyMissing: options.onlyMissing });
      for (const [date, data] of entries) {
        if (!options.onlyMissing || !docs.has(date)) docs.set(date, data);
      }
      return entries.size;
    },
  } as unknown as MongoDBService;
  const lunch: CornerMealSource = {
    time: "중식",
    operatingHours: null,
    corners: [{ name: "일반식", price: null, items: ["쌀밥"] }],
  };
  const options = {
    now: parseLocalDate("2026-12-31"),
    fetchList: async (page = 1) => {
      pages.push(page);
      return page === 1 ? articles.slice(0, 3) : articles.slice(3);
    },
    readMenu: async (article: DonggukArticle, dates: string[]) => {
      reads.push(article.weekStart);
      return new Map(dates.map((date) => [date, date === "2026-12-25" || date === "2027-01-01" ? [] : [lunch]]));
    },
  };
  return { db, docs, reads, options, pages, writes };
}

describe("runDguRefresh", () => {
  test("fills only missing dates in the previous two weeks and skips their OCR on retry", async () => {
    const { db, docs, reads, options, pages, writes } = setup();
    const existing = { meals: [] };
    docs.set("2026-12-15", existing);

    await runDguRefresh(db, "all", options);
    expect(reads).toEqual(["2026-12-28", "2027-01-04", "2026-12-21", "2026-12-14"]);
    expect(pages).toEqual([1, 2]);
    expect(writes.map(({ dates, onlyMissing }) => [dates.length, onlyMissing])).toEqual([
      [5, false],
      [5, false],
      [5, true],
      [4, true],
    ]);
    expect(docs.size).toBe(20);
    expect(docs.get("2026-12-15")).toBe(existing);
    expect(docs.get("2026-12-14")?.meals).toHaveLength(1);
    expect(docs.get("2026-12-25")?.meals).toEqual([]);
    expect(docs.get("2026-12-31")?.meals).toHaveLength(1);
    expect(docs.get("2027-01-01")?.meals).toEqual([]);

    reads.length = 0;
    await runDguRefresh(db, "all", options);
    expect(reads).toEqual(["2026-12-28", "2027-01-04"]);
  });

  test("skips the second page once all weeks are covered and prefers the newest revision", async () => {
    const { db, options } = setup();
    const pages: number[] = [];
    const seqs: number[] = [];
    await runDguRefresh(db, "all", {
      ...options,
      fetchList: async (page) => {
        pages.push(page);
        return [...articles, { ...articles[1], seq: 100 }];
      },
      readMenu: (article, dates) => {
        seqs.push(article.seq);
        return options.readMenu(article, dates);
      },
    });
    expect(pages).toEqual([1]);
    expect(seqs).toEqual([100, 0, 2, 3]);
  });

  test("a failed second page leaves first-page work intact", async () => {
    const { db, options, docs } = setup();
    await runDguRefresh(db, "all", {
      ...options,
      fetchList: async (page) => {
        if (page === 2) throw new Error("offline");
        return [articles[1]];
      },
    });
    expect(docs.size).toBe(5);
  });

  test("today only refreshes the current week", async () => {
    const { db, docs, reads, options } = setup();
    await runDguRefresh(db, "today", options);
    expect(reads).toEqual(["2026-12-28"]);
    expect(docs.size).toBe(5);
  });

  test("does not save partial OCR results as closures and retries the affected week", async () => {
    const { db, docs, reads, options } = setup();
    await runDguRefresh(db, "all", {
      ...options,
      readMenu: async (article, dates) => {
        const week = await options.readMenu(article, dates);
        week.delete("2026-12-24");
        return week;
      },
    });
    expect(docs.size).toBe(15);
    expect(docs.has("2026-12-21")).toBe(false);
    expect(docs.has("2026-12-14")).toBe(true);

    reads.length = 0;
    await runDguRefresh(db, "all", options);
    expect(reads).toEqual(["2026-12-28", "2027-01-04", "2026-12-21"]);
    expect(docs.size).toBe(20);
  });
});
