import { expect, mock, spyOn, test } from "bun:test";
import { createCoopProviders } from "@/providers/dgu-coop";
import type { CoopWeek } from "@/providers/dgu-coop/scrape";
import { createCoopRefresh } from "@/providers/dgu-coop/service";
import { seoulDate } from "@/utils/date";

test("concurrent floor refreshes share requests and honor confirmed closures", async () => {
  const [first, second, third] = createCoopProviders();
  const date = seoulDate();
  const menu = {
    meals: [{ time: "중식", operatingHours: null, corners: [{ name: "집밥", items: ["돈까스"], price: "7,000" }] }],
  };
  const closed = { meals: [] };
  const readWeek = mock(async (): Promise<CoopWeek> => new Map([["third", new Map([[date, menu]])]]));
  const readClosed = mock(async () => ["second" as const]);
  const refresh = createCoopRefresh(readWeek, readClosed);
  const saves = [first, second, third].map(({ db }) => spyOn(db, "saveMeals").mockResolvedValue(1));
  await Promise.all([
    refresh("first", first.db, "today"),
    refresh("second", second.db, "today"),
    refresh("third", third.db, "today"),
  ]);
  expect(readWeek).toHaveBeenCalledTimes(1);
  expect(readClosed).toHaveBeenCalledTimes(1);
  expect(saves[0]).not.toHaveBeenCalled();
  expect(saves[1]).toHaveBeenCalledWith(new Map([[date, closed]]));
  expect(saves[2]).toHaveBeenCalledWith(new Map([[date, menu]]));
  await refresh("third", third.db, "today");
  expect(readWeek).toHaveBeenCalledTimes(2);
});

test("a failed week does not block adjacent weeks or cause an empty replacement", async () => {
  const [first] = createCoopProviders();
  const readWeek = mock(async (offset: number): Promise<CoopWeek> => {
    if (offset === 0) throw new Error("offline");
    if (offset !== -3) return new Map();
    return new Map([["first", new Map([["2026-12-08", { meals: [] }]])]]);
  });
  const save = spyOn(first.db, "saveMeals").mockResolvedValue(1);
  await createCoopRefresh(readWeek)("first", first.db, "all");
  expect(readWeek.mock.calls.map(([offset]) => offset)).toEqual([0, 1, -1, -2, -3, -4]);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(new Map([["2026-12-08", { meals: [] }]]), { onlyMissing: true });
});
