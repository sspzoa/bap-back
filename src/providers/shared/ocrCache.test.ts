import { describe, expect, mock, test } from "bun:test";
import type { MongoDBService } from "@/core/mongodb";
import { cachedWeeklyMenu, ensureOcrCacheIndex } from "./ocrCache";
import { breakfastMenuTool, menuTool } from "./ocrSchema";

const date = "2026-12-31";
const holiday = "2027-01-01";
const request = {
  image: { bytes: Buffer.from("first picture"), mediaType: "image/jpeg" as const },
  dates: [date, holiday],
  prompt: "주간 식단",
  model: "test-model",
  schema: menuTool.function,
};
const lunch = {
  time: "중식",
  operatingHours: "",
  corners: [{ name: "일반식", price: " 6,500 ", items: ["쌀밥"] }],
};
const open = { date, meals: [lunch] };
const closed = { date: holiday, meals: [] };
const valid = { days: [open, closed] };

function setup() {
  const records = new Map<string, { data: unknown; createdAt: Date }>();
  const collection = {
    createIndex: mock(async () => "createdAt_1"),
    findOne: mock(async ({ _id }: { _id: string }) => records.get(_id) ?? null),
    replaceOne: mock(async ({ _id }: { _id: string }, entry: { data: unknown; createdAt: Date }) => {
      records.set(_id, structuredClone(entry));
    }),
  };
  function connect() {
    return { getDb: () => ({ collection: () => collection }) } as unknown as MongoDBService;
  }
  return { db: connect(), connect, records, collection, extract: mock(async () => valid) };
}

describe("persistent weekly menu OCR cache", () => {
  test("accepts and reuses breakfast only for the three-meal tool", async () => {
    const { db, records } = setup();
    const breakfast = { ...lunch, time: "조식" };
    const extract = mock(async () => ({ days: [{ date, meals: [breakfast, lunch] }, closed] }));
    await expect(cachedWeeklyMenu(db, request, extract)).rejects.toThrow();
    expect(records.size).toBe(0);

    const full = { ...request, schema: breakfastMenuTool.function, includeBreakfast: true };
    await cachedWeeklyMenu(db, full, extract);
    const cached = await cachedWeeklyMenu(db, full, extract);
    expect(cached.get(date)?.map((meal) => meal.time)).toEqual(["조식", "중식"]);
    expect(extract).toHaveBeenCalledTimes(2);
  });

  test("persists only validated data with a TTL and recovers normalized menus after reconnecting", async () => {
    const { db, records, connect, extract, collection } = setup();
    await ensureOcrCacheIndex(db);
    expect(collection.createIndex).toHaveBeenCalledWith({ createdAt: 1 }, { expireAfterSeconds: 60 * 86400 });

    const first = await cachedWeeklyMenu(db, request, extract);
    const next = await cachedWeeklyMenu(connect(), request, extract);
    expect(next).toEqual(first);
    expect(next.get(date)?.[0].corners[0].price).toBe("6,500");
    expect(next.get(holiday)).toEqual([]);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(records.size).toBe(1);
    expect([...records.keys()][0]).toMatch(/^[a-f0-9]{64}$/);
    expect([...records.values()][0]).toEqual({ data: valid, createdAt: expect.any(Date) });
  });

  test("changes the key for new bytes, date columns, model, instructions or tool schema", async () => {
    const { db, records, extract } = setup();
    const variants = [
      {},
      { image: { ...request.image, bytes: Buffer.from("second picture") } },
      { dates: [holiday, date] },
      { model: "another-model" },
      { prompt: "수정된 안내" },
      { schema: { version: 2 } },
    ];
    for (const changes of variants) {
      await cachedWeeklyMenu(db, { ...request, ...changes }, extract);
    }
    expect(records.size).toBe(variants.length);
    expect(extract).toHaveBeenCalledTimes(variants.length);
  });

  test("coalesces concurrent reads only within the same provider", async () => {
    const { db, extract, collection } = setup();
    const other = setup();
    await Promise.all([
      cachedWeeklyMenu(db, request, extract),
      cachedWeeklyMenu(db, request, extract),
      cachedWeeklyMenu(other.db, request, other.extract),
    ]);
    expect(collection.findOne).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(other.extract).toHaveBeenCalledTimes(1);
  });

  test("rejects partial, duplicate and mismatched days without caching or blocking a later retry", async () => {
    const { db, extract, records } = setup();
    for (const days of [[open], [open, open], [closed, { ...open, date: "2027-01-02" }]]) {
      await expect(cachedWeeklyMenu(db, request, async () => ({ days }))).rejects.toThrow();
    }
    expect(records.size).toBe(0);
    await cachedWeeklyMenu(db, request, extract);
    expect(records.size).toBe(1);
  });

  test("replaces a corrupt record only after a valid OCR response", async () => {
    const { db, records, extract } = setup();
    await cachedWeeklyMenu(db, request, extract);
    const entry = [...records.values()][0];
    entry.data = { days: [closed] };
    await expect(cachedWeeklyMenu(db, request, async () => ({ days: null }))).rejects.toThrow();
    expect([...records.values()][0]).toBe(entry);
    expect((await cachedWeeklyMenu(db, request, extract)).get(holiday)).toEqual([]);
    expect([...records.values()][0].data).toEqual(valid);
    expect(extract).toHaveBeenCalledTimes(2);
  });
});
