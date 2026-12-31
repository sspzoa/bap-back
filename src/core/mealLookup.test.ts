import { describe, expect, test } from "bun:test";
import { MealNoOperationError, MealNotFoundError } from "@/core/errors";
import { getCachedMealDataOrThrow } from "@/core/mealLookup";

function fakeDb<T>(docs: Record<string, T>) {
  const ids = Object.keys(docs).sort();

  return {
    getMealData: async (date: string) => docs[date] ?? null,
    getMealDateRange: async () => (ids.length ? { first: ids[0], last: ids[ids.length - 1] } : null),
  };
}

describe("getCachedMealDataOrThrow", () => {
  test("returns a cache hit", async () => {
    const data = await getCachedMealDataOrThrow<{ value: string }>(
      fakeDb({ "2026-08-20": { value: "ok" } }),
      "2026-08-20",
    );
    expect(data.value).toBe("ok");
  });

  test("throws MealNotFoundError when the date is outside stored range", async () => {
    const db = fakeDb({ "2026-08-17": {}, "2026-08-21": {} });
    await expect(getCachedMealDataOrThrow(db, "2026-08-10")).rejects.toBeInstanceOf(MealNotFoundError);
    await expect(getCachedMealDataOrThrow(db, "2026-08-25")).rejects.toBeInstanceOf(MealNotFoundError);
  });

  test("throws MealNoOperationError when the date is in range but missing", async () => {
    const db = fakeDb({ "2026-08-17": {}, "2026-08-21": {} });
    await expect(getCachedMealDataOrThrow(db, "2026-08-19")).rejects.toBeInstanceOf(MealNoOperationError);
  });

  test("throws MealNotFoundError when the collection is empty", async () => {
    await expect(getCachedMealDataOrThrow(fakeDb({}), "2026-08-20")).rejects.toBeInstanceOf(MealNotFoundError);
  });
});
