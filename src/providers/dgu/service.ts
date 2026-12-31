import { logger } from "@/core/logger";
import type { MongoDBService } from "@/core/mongodb";
import { DGU_CONFIG } from "@/providers/dgu/config";
import { readWeek } from "@/providers/dgu/ocr";
import { articlesByWeek, type DflexArticle, fetchArticleList } from "@/providers/dgu/scrape";
import {
  fetchWeeklyArticles,
  refreshWeeks,
  type WeekJob,
  type WeeklyRefreshOptions,
} from "@/providers/shared/weeklyRefresh";
import type { ScheduleEntry } from "@/providers/types";
import { formatDate, parseLocalDate, seoulDate, weekMonday } from "@/utils/date";

export async function runDguRefresh(
  db: MongoDBService,
  refreshType: ScheduleEntry["refreshType"],
  {
    now = parseLocalDate(seoulDate()),
    fetchList = fetchArticleList,
    readMenu = readWeek,
  }: WeeklyRefreshOptions<DflexArticle> = {},
): Promise<void> {
  // Refresh this week and next, then fill gaps in the two preceding weeks.
  const offsets = refreshType === "all" ? [0, 1, -1, -2] : [0];
  const targets = offsets.map((offset) => {
    const date = new Date(now);
    date.setDate(now.getDate() + offset * 7);
    return { monday: weekMonday(formatDate(date)), offset };
  });
  const articles = await fetchWeeklyArticles(fetchList, (first) => {
    const weeks = articlesByWeek(first);
    return targets.some(({ monday }) => !weeks.has(monday));
  });

  const weeks = articlesByWeek(articles);
  const jobs: WeekJob<DflexArticle>[] = [];
  for (const { monday, offset } of targets) {
    const article = weeks.get(monday);
    if (article) jobs.push({ article, onlyMissing: offset < 0 });
    else if (offset === 0) logger.warn(`No D-Flex article found for the week of ${monday}`);
  }
  await refreshWeeks(db, DGU_CONFIG, jobs, readMenu);
}
