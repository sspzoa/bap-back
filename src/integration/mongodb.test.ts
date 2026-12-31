import { expect, test } from "bun:test";
import { MongoDBService } from "@/core/mongodb";
import { cafeteriaToPublic } from "@/core/publicMenu";
import { backfillFoodSearch } from "@/providers/kdmhs/backfill";
import { KDMHS_CONFIG } from "@/providers/kdmhs/config";
import { createEmptyDay } from "@/providers/kdmhs/parse";
import { FOOD_SEARCH_INDEX, searchLatestFoodImage, withFoodSearchKeys } from "@/providers/kdmhs/search";
import type { CafeteriaData } from "@/providers/kdmhs/types";
import { cachedWeeklyMenu, ensureOcrCacheIndex } from "@/providers/shared/ocrCache";

// Intentionally independent of MONGODB_URI. Each run owns a random, local database.
const testUri = process.env.BAP_TEST_MONGODB_URI;
const local = /^mongodb:\/\/(?:localhost|127\.0\.0\.1):\d+\/?$/;
function menu(food: string) {
  const data = createEmptyDay();
  data.lunch.regular = [food, "$literal"];
  return data;
}

test.skipIf(!testUri)("MongoDB batch writes, rolling search migration and OCR reuse", async () => {
  if (!testUri || !local.test(testUri)) throw new Error("Provide a local test MongoDB URI including a port");
  const db = new MongoDBService(testUri, `bap_test_${crypto.randomUUID()}`, "meal_data");
  await db.connect();
  try {
    await db.createIndexes([{ key: { updatedAt: 1 } }, FOOD_SEARCH_INDEX]);
    const batch = new Map([
      ["2024-01-01", menu("현미밥")],
      ["2024-01-02", menu("김치 볶음밥")],
    ]);
    expect(await db.saveMeals(batch)).toBe(2);
    const before = await db.getCollection().findOne({ _id: "2024-01-02" });
    expect(await db.saveMeals(batch)).toBe(0);
    expect(await db.saveMeals(new Map([["2024-01-02", menu("replacement")]]), { onlyMissing: true })).toBe(0);
    await db.saveMealData("2024-01-03", withFoodSearchKeys(menu("김치전")));
    const days = await db.getMealsByDates<CafeteriaData>([...batch.keys(), "2024-01-04"]);
    expect(days).toEqual(batch);
    expect(await db.getStoredDates([...batch.keys(), "2024-01-04"])).toEqual(new Set(batch.keys()));
    expect(await db.getMealDateRange()).toEqual({ first: "2024-01-01", last: "2024-01-03" });
    expect((await db.getStats()).totalMealData).toBe(3);
    await expect(db.saveMeals(new Map([["2024-02-30", menu("오류")]]))).rejects.toThrow("Invalid meal date");

    expect((await searchLatestFoodImage(db, "치볶음"))?.date).toBe("2024-01-02");
    expect(await backfillFoodSearch(db)).toEqual({ pending: 2, updated: 0 });
    expect(await backfillFoodSearch(db, true)).toEqual({ pending: 0, updated: 2 });
    expect(await backfillFoodSearch(db, true)).toEqual({ pending: 0, updated: 0 });
    const after = await db.getCollection().findOne({ _id: "2024-01-02" });
    expect(after?.createdAt).toEqual(before?.createdAt);
    expect(after?.updatedAt).toEqual(before?.updatedAt);
    expect((await searchLatestFoodImage(db, "김치"))?.date).toBe("2024-01-03");
    expect((await searchLatestFoodImage(db, "치볶음"))?.date).toBe("2024-01-02");
    expect(await searchLatestFoodImage(db, "치킨")).toBeNull();
    const day = await db.getMealData<CafeteriaData>("2024-01-02");
    if (!day) throw new Error("Missing original menu");
    expect(JSON.stringify(cafeteriaToPublic(KDMHS_CONFIG.presentation.meals, day))).not.toContain("foodSearchV1");

    await ensureOcrCacheIndex(db);
    const request = {
      image: { bytes: Buffer.from("fixture"), mediaType: "image/png" as const },
      dates: ["2024-01-01"],
      prompt: "p",
      model: "test",
      schema: {},
    };
    const extract = async () => ({ days: [{ date: "2024-01-01", meals: [] }] });
    await cachedWeeklyMenu(db, request, extract);
    await db.disconnect();
    await db.connect();
    const cached = await cachedWeeklyMenu(db, request, async () => {
      throw new Error("unexpected OCR after reconnect");
    });
    expect(cached.get("2024-01-01")).toEqual([]);
  } finally {
    try {
      await db.getDb().dropDatabase();
    } finally {
      await db.disconnect();
    }
  }
});
