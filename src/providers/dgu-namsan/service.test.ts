import { expect, spyOn, test } from "bun:test";
import { parseWeeklyMenu } from "@/providers/shared/ocrSchema";
import type { CornerDayMenu } from "@/providers/shared/provider";
import { parseLocalDate } from "@/utils/date";
import { createNamsanProvider } from ".";
import { runNamsanRefresh } from "./service";

test("a mixed academic and vacation week keeps breakfast and the shortened lunch hours on the right days", async () => {
  const provider = createNamsanProvider();
  const docs = new Map<string, CornerDayMenu>();
  spyOn(provider.db, "saveMeals").mockImplementation(async (entries) => {
    for (const [date, data] of entries) docs.set(date, data as CornerDayMenu);
    return entries.size;
  });
  const breakfast = {
    time: "조식",
    operatingHours: "08:20~09:30",
    corners: [{ name: "천원의 아침밥", price: "1,000", items: ["토스트/오트밀브레드"] }],
  };
  const lunch = {
    time: "중식",
    operatingHours: "11:30~13:30",
    corners: [{ name: "일반식", price: "6,500", items: ["양념치킨가스"] }],
  };
  await runNamsanRefresh(provider.db, "today", {
    now: parseLocalDate("2026-12-15"),
    fetchList: async () => [{ seq: 219282, title: "주간 식단표", weekStart: "2026-12-14", weekEnd: "2026-12-18" }],
    readMenu: async (_, dates) => {
      const days = dates.map((date, i) => ({ date, meals: i === 0 ? [breakfast, lunch] : [lunch] }));
      return parseWeeklyMenu({ days }, dates, true).menus;
    },
  });
  expect(docs.size).toBe(5);
  spyOn(provider.db, "getMealData")
    .mockResolvedValueOnce(docs.get("2026-12-14")!)
    .mockResolvedValueOnce(docs.get("2026-12-15")!);
  const monday = await provider.getMealData("2026-12-14");
  expect(monday.meals.map((meal) => meal.id)).toEqual(["breakfast", "lunch", "dinner"]);
  expect(monday.meals[0].groups[0]).toMatchObject({ label: "천원의 아침밥", price: "1,000" });
  const tuesday = await provider.getMealData("2026-12-15");
  expect(tuesday.meals[0].groups).toEqual([]);
  expect(tuesday.meals[1].operatingHours).toBe("11:30~13:30");
  expect(tuesday.meals[1].groups[0].items).toEqual(["양념치킨가스"]);
});
