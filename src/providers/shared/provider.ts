import type { IndexDescription } from "mongodb";
import { CONFIG } from "@/core/config";
import { getCachedMealDataOrThrow } from "@/core/mealLookup";
import { MongoDBService } from "@/core/mongodb";
import { type CornerMealSource, cornerMenuToPublic } from "@/core/publicMenu";
import type { PublicDayMenu, PublicFoodSearchResult } from "@/core/types";
import { ensureOcrCacheIndex } from "@/providers/shared/ocrCache";
import type { MealProvider, ProviderConfig, ScheduleEntry } from "@/providers/types";

interface ProviderOperations {
  indexes?: IndexDescription[];
  setup?(db: MongoDBService): Promise<void>;
  getMealData(db: MongoDBService, date: string): Promise<PublicDayMenu>;
  runRefresh(db: MongoDBService, type: ScheduleEntry["refreshType"]): Promise<void>;
  searchFood?(db: MongoDBService, food: string): Promise<PublicFoodSearchResult | null>;
}

export function createMealProvider(
  config: ProviderConfig,
  { getMealData, runRefresh, searchFood, indexes = [], setup }: ProviderOperations,
): MealProvider {
  const db = new MongoDBService(CONFIG.MONGODB_URI, config.dbName, config.collection);
  return {
    config,
    db,
    async init() {
      await db.connect();
      await db.createIndexes([{ key: { updatedAt: 1 } }, ...indexes]);
      await setup?.(db);
    },
    shutdown: () => db.disconnect(),
    getStats: () => db.getStats(),
    getMealData: (date) => getMealData(db, date),
    runRefresh: (type) => runRefresh(db, type),
    ...(searchFood && { searchFood: (food: string) => searchFood(db, food) }),
  };
}

export interface CornerDayMenu {
  meals: CornerMealSource[];
}

export function createCornerProvider(
  config: ProviderConfig,
  runRefresh: ProviderOperations["runRefresh"],
  { useOcr = true } = {},
): MealProvider {
  return createMealProvider(config, {
    setup: useOcr ? ensureOcrCacheIndex : undefined,
    async getMealData(db, date) {
      const data = await getCachedMealDataOrThrow<CornerDayMenu>(db, date);
      return cornerMenuToPublic(config.presentation.meals, data.meals);
    },
    runRefresh,
  });
}
