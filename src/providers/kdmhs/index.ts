import { logger } from "@/core/logger";
import { cafeteriaToPublic } from "@/core/publicMenu";
import { backfillFoodSearch } from "@/providers/kdmhs/backfill";
import { KDMHS_CONFIG } from "@/providers/kdmhs/config";
import { FOOD_SEARCH_INDEX, searchLatestFoodImage } from "@/providers/kdmhs/search";
import { getCafeteriaData, runKdmhsRefresh } from "@/providers/kdmhs/service";
import { createMealProvider } from "@/providers/shared/provider";
import type { MealProvider } from "@/providers/types";

export function createKdmhsProvider(): MealProvider {
  return createMealProvider(KDMHS_CONFIG, {
    indexes: [FOOD_SEARCH_INDEX],
    async getMealData(db, date) {
      return cafeteriaToPublic(KDMHS_CONFIG.presentation.meals, await getCafeteriaData(db, date));
    },
    async runRefresh(db, type) {
      await runKdmhsRefresh(db, type);
      if (type !== "all") return;
      // The API stays available while old entries still use the unindexed fallback.
      const { pending } = await backfillFoodSearch(db);
      if (pending > 0) {
        logger.info("KDMHS search keys pending", { pending });
        logger.info("KDMHS search key backfill", await backfillFoodSearch(db, true));
      }
    },
    async searchFood(db, foodName) {
      const match = await searchLatestFoodImage(db, foodName);
      if (!match) return null;
      const { menuName, image, date, mealType, section } = match;
      return { foodName, matchedMenu: menuName, image, date, mealType, section };
    },
  });
}
