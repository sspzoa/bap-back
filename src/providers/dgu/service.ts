import { logger } from "@/core/logger";
import { getCachedMealDataOrThrow } from "@/core/mealLookup";
import type { MongoDBService } from "@/core/mongodb";
import { extractWeeklyMenu } from "@/providers/dgu/ocr";
import {
  type DflexArticle,
  enumerateWeekdays,
  fetchArticleImageUrl,
  fetchArticleList,
  fetchImage,
  findArticleForDate,
} from "@/providers/dgu/scrape";
import type { DguMenu } from "@/providers/dgu/types";
import { formatDate, parseLocalDate } from "@/utils/date";

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

async function readWeek(article: DflexArticle, dates: string[]) {
  const imageUrl = await fetchArticleImageUrl(article.seq);
  if (!imageUrl) throw new Error(`No menu image found for D-Flex article ${article.seq}`);

  const image = await fetchImage(imageUrl);
  const expectedDates = dates.map((date) => ({ date, weekday: WEEKDAY_LABELS[parseLocalDate(date).getDay()] }));
  return extractWeeklyMenu(image, expectedDates);
}

async function refreshWeekFromArticle(
  db: MongoDBService,
  article: DflexArticle,
  onlyMissing: boolean,
  readMenu: typeof readWeek,
): Promise<number> {
  const dates = enumerateWeekdays(article.weekStart, article.weekEnd);
  const stored = onlyMissing ? await db.getCollection().distinct("_id", { _id: { $in: dates } }) : [];
  const toSave = dates.filter((date) => !stored.includes(date));
  if (!toSave.length) return 0;

  // OCR always needs every column, even when only one day is missing. An explicit [] is a closed day.
  const mealsByDate = await readMenu(article, dates);
  if (dates.some((date) => !mealsByDate.has(date))) {
    throw new Error(`Incomplete D-Flex OCR result for article ${article.seq}`);
  }

  for (const date of toSave) {
    const data: DguMenu = { meals: mealsByDate.get(date)! };
    await db.saveMealData(date, data);
  }
  return toSave.length;
}

export async function getDguMenu(db: MongoDBService, dateParam: string): Promise<DguMenu> {
  return getCachedMealDataOrThrow<DguMenu>(db, dateParam);
}

export async function runDguRefresh(
  db: MongoDBService,
  refreshType: "today" | "all",
  options?: { now?: Date; fetchList?: typeof fetchArticleList; readMenu?: typeof readWeek },
): Promise<void> {
  const refreshLogger = logger.operation("dgu-refresh");
  const timer = refreshLogger.time();

  try {
    refreshLogger.info(`Starting D-Flex cafeteria data refresh (${refreshType})`);

    const today = options?.now ?? new Date();
    const fetchList = options?.fetchList ?? fetchArticleList;
    const articles = refreshType === "all" ? [...(await fetchList(1)), ...(await fetchList(2))] : await fetchList(1);

    // Refresh this week and next as usual, then fill gaps in the two preceding weeks.
    const weekOffsets = refreshType === "all" ? [0, 1, -1, -2] : [0];
    let successCount = 0;
    let errorCount = 0;

    for (const offset of weekOffsets) {
      const target = new Date(today);
      target.setDate(today.getDate() + offset * 7);
      const article = findArticleForDate(articles, formatDate(target));
      if (!article) {
        if (offset === 0) refreshLogger.warn(`No D-Flex article found for the week of ${formatDate(target)}`);
        continue;
      }

      try {
        const saved = await refreshWeekFromArticle(db, article, offset < 0, options?.readMenu ?? readWeek);
        if (!saved) continue;
        refreshLogger.info(`✓ Saved ${saved} days for D-Flex week ${article.weekStart} ~ ${article.weekEnd}`);
        successCount++;
      } catch (error) {
        errorCount++;
        refreshLogger.error(`✗ Failed D-Flex week ${article.weekStart} ~ ${article.weekEnd}`, error);
      }
    }

    timer(`D-Flex refresh completed (${refreshType}): ${successCount} success, ${errorCount} errors`);
  } catch (error) {
    refreshLogger.error("D-Flex cafeteria refresh failed", error);
    throw error;
  }
}
