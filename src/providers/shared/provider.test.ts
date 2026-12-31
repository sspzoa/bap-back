import { describe, expect, mock, spyOn, test } from "bun:test";
import { createDguProvider } from "@/providers/dgu";
import { createNamsanProvider } from "@/providers/dgu-namsan";
import { KDMHS_CONFIG } from "@/providers/kdmhs/config";
import { createMealProvider } from "./provider";

describe("provider factory", () => {
  test("binds reads, scheduled refreshes, and optional search to the provider's own database", async () => {
    const handlers = {
      getMealData: mock(async () => ({ meals: [] })),
      runRefresh: mock(async () => {}),
      searchFood: mock(async () => null),
    };
    const provider = createMealProvider(KDMHS_CONFIG, handlers);
    await provider.getMealData("2026-12-31");
    await provider.runRefresh("all");
    await provider.searchFood?.("김치전");
    expect(handlers.getMealData).toHaveBeenCalledWith(provider.db, "2026-12-31");
    expect(handlers.runRefresh).toHaveBeenCalledWith(provider.db, "all");
    expect(handlers.searchFood).toHaveBeenCalledWith(provider.db, "김치전");
  });

  test("the same corner data uses each provider's configured hours without exposing raw fields", async () => {
    const dgu = createDguProvider();
    const namsan = createNamsanProvider();
    expect(dgu.db).not.toBe(namsan.db);
    for (const provider of [dgu, namsan]) {
      const source = {
        meals: [{ time: "중식", operatingHours: null, corners: [{ name: "A", price: "6,500", items: ["쌀밥"] }] }],
      };
      spyOn(provider.db, "getMealData").mockResolvedValue(source);
      const { meals } = await provider.getMealData("2026-12-31");
      const lunch = meals.find((meal) => meal.id === "lunch")!;
      expect(lunch.operatingHours).toBe(
        provider.config.presentation.meals.find((slot) => slot.id === "lunch")!.operatingHours,
      );
      expect(lunch.groups).toEqual([{ id: "A", label: "A", price: "6,500", items: ["쌀밥"] }]);
      expect(lunch).not.toHaveProperty("corners");
      expect(meals.filter((meal) => meal !== lunch).every((meal) => meal.groups.length === 0)).toBe(true);
      expect(provider.searchFood).toBeUndefined();
    }
  });
});
