import { MealNoOperationError, MealNotFoundError } from "@/core/errors";

interface MealReader<TData> {
  getMealData(date: string): Promise<TData | null>;
  getMealDateRange(): Promise<{ first: string; last: string } | null>;
}

export async function getCachedMealDataOrThrow<TData>(db: MealReader<TData>, dateParam: string): Promise<TData> {
  const cachedData = await db.getMealData(dateParam);
  if (cachedData !== null) {
    return cachedData;
  }

  // ISO calendar keys sort chronologically. Only a miss needs a range lookup.
  const range = await db.getMealDateRange();
  if (!range || dateParam < range.first || dateParam > range.last) throw new MealNotFoundError();
  throw new MealNoOperationError();
}
