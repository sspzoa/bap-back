import type { IndexDescription } from "mongodb";
import type { MongoDBService } from "@/core/mongodb";
import {
  type CafeteriaData,
  type FoodSearchResult,
  MEAL_IDS,
  MENU_SECTIONS,
  type MealDataDocument,
} from "@/providers/kdmhs/types";
import { seoulDate } from "@/utils/date";

export const FOOD_SEARCH_INDEX: IndexDescription = { key: { "data.foodSearchV1": 1, _id: -1 } };

/** A single character covers one-letter searches. Consecutive pairs narrow longer queries. */
export function foodSearchKeys(data: CafeteriaData): string[] {
  const keys = new Set<string>();
  for (const mealId of MEAL_IDS) {
    for (const section of MENU_SECTIONS) {
      const items = data[mealId]?.[section];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (typeof item !== "string") continue;
        const chars = Array.from(normalizeSearchText(item));
        for (const [i, char] of chars.entries()) {
          keys.add(char);
          if (i > 0) keys.add(chars[i - 1] + char);
        }
      }
    }
  }
  return [...keys];
}

export function withFoodSearchKeys(data: CafeteriaData) {
  return { ...data, foodSearchV1: foodSearchKeys(data) };
}

/** Read newest first. Returning from the loop also releases a MongoDB cursor on the first match. */
export async function findLatestFoodMatch(
  documents: AsyncIterable<MealDataDocument> | Iterable<MealDataDocument>,
  foodName: string,
): Promise<FoodSearchResult | null> {
  const query = normalizeSearchText(foodName);
  if (!query) {
    return null;
  }

  for await (const document of documents) {
    for (const mealType of MEAL_IDS) {
      const meal = document.data[mealType];
      if (!meal) {
        continue;
      }

      for (const section of MENU_SECTIONS) {
        const menuNames = meal[section];
        if (!Array.isArray(menuNames)) {
          continue;
        }

        const menuName = menuNames.find(
          (name) => typeof name === "string" && normalizeSearchText(name).includes(query),
        );

        if (menuName) {
          return {
            image: meal.image,
            date: document._id,
            mealType,
            section,
            menuName,
          };
        }
      }
    }
  }

  return null;
}

function normalizeSearchText(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

export async function searchLatestFoodImage(db: MongoDBService, foodName: string): Promise<FoodSearchResult | null> {
  const prefix = Array.from(normalizeSearchText(foodName)).slice(0, 2).join("");
  if (!prefix) return null;
  // Match older documents without keys until their backfill runs. Verify the complete
  // substring against individual menu items before returning a photo.
  const documents = db
    .getCollection<MealDataDocument>()
    .find(
      { _id: { $lt: seoulDate() }, "data.foodSearchV1": { $in: [prefix, null] } },
      { projection: { "data.foodSearchV1": 0, createdAt: 0, updatedAt: 0 } },
    )
    .sort({ _id: -1 })
    .batchSize(16);
  return findLatestFoodMatch(documents, foodName);
}
