import type { MealDocument } from "@/core/mongodb";
import type { CafeteriaDaySource, CafeteriaMealSource } from "@/core/publicMenu";

export const MEAL_IDS = ["breakfast", "lunch", "dinner"] as const;
export const MENU_SECTIONS = ["regular", "simple", "plus"] as const;
export type ProcessedMeal = CafeteriaMealSource;
export type CafeteriaData = CafeteriaDaySource;
export type CafeteriaWeekData = Record<string, CafeteriaData>;
export type MealDataDocument = MealDocument<CafeteriaData & { foodSearchV1?: string[] | null }>;

export interface FoodSearchResult {
  image: string;
  date: string;
  mealType: (typeof MEAL_IDS)[number];
  section: (typeof MENU_SECTIONS)[number];
  menuName: string;
}
