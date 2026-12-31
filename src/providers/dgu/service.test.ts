import { describe, expect, test } from "bun:test";
import type { MongoDBService } from "@/core/mongodb";
import { type DflexArticle, parseWeekRange } from "@/providers/dgu/scrape";
import { runDguRefresh } from "@/providers/dgu/service";
import type { DguMeal, DguMenu } from "@/providers/dgu/types";
import { parseLocalDate } from "@/utils/date";

const articles: DflexArticle[] = [
  "[2027-01-04 ~ 2027-01-08]",
  "[2026-12-28 ~ 2027-01-01]",
  "[2026-12-21 ~ 2026-12-25]",
  "[2026-12-14 ~ 2026-12-18]",
  "[2026.12.07. ~ 2026.12.11.]",
].map((title, seq) => ({ seq, title, ...parseWeekRange(title)! }));

function setup() {
  const docs = new Map<string, DguMenu>();
  const reads: string[] = [];
  const db = {
    getCollection: () => ({
      distinct: async (_key: string, filter: { _id: { $in: string[] } }) =>
        filter._id.$in.filter((date) => docs.has(date)),
    }),
    saveMealData: async (date: string, data: DguMenu) => {
      docs.set(date, data);
    },
  } as unknown as MongoDBService;
  const lunch: DguMeal = {
    time: "중식",
    operatingHours: null,
    corners: [{ name: "일반식", price: null, items: ["쌀밥"] }],
  };
  const options = {
    now: parseLocalDate("2026-12-31"),
    fetchList: async (page = 1) => (page === 1 ? articles.slice(0, 3) : articles.slice(3)),
    readMenu: async (article: DflexArticle, dates: string[]) => {
      reads.push(article.weekStart);
      return new Map(dates.map((date) => [date, date === "2026-12-25" || date === "2027-01-01" ? [] : [lunch]]));
    },
  };
  return { db, docs, reads, options };
}

describe("runDguRefresh", () => {
  test("fills only missing dates in the previous two weeks and skips their OCR on retry", async () => {
    const { db, docs, reads, options } = setup();
    const existing = { meals: [] };
    docs.set("2026-12-15", existing);

    await runDguRefresh(db, "all", options);
    expect(reads).toEqual(["2026-12-28", "2027-01-04", "2026-12-21", "2026-12-14"]);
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
