import type { MongoDBService } from "@/core/mongodb";
import type { MealProvider, ProviderConfig } from "@/providers/types";

export function fakeProvider(id: string, overrides: Partial<MealProvider> = {}): MealProvider {
  const config: ProviderConfig = {
    id,
    name: id,
    basePath: `/${id}`,
    dbName: id,
    collection: "meal_data",
    schedule: [],
    presentation: {
      id,
      name: id,
      schoolName: id,
      basePath: `/${id}`,
      description: id,
      keywords: [id],
      features: { foodSearch: Boolean(overrides.searchFood) },
      meals: [
        {
          id: "lunch",
          title: "점심",
          operatingHours: null,
          icon: "/icon/lunch.svg",
          background: "/img/lunch.svg",
          activeUntilHour: 14,
        },
      ],
    },
  };

  return {
    config,
    db: {} as MongoDBService,
    init: async () => {},
    shutdown: async () => {},
    getMealData: async () => ({
      meals: [
        {
          id: "lunch",
          title: "점심",
          operatingHours: null,
          kcal: 800,
          image: null,
          groups: [{ id: "regular", label: null, price: null, items: ["밥"] }],
        },
      ],
    }),
    getStats: async () => ({ totalMealData: 3, lastUpdated: new Date("2026-08-25T00:00:00.000Z") }),
    runRefresh: async () => {},
    ...overrides,
  };
}
