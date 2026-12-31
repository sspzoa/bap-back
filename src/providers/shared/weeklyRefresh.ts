import { logger } from "@/core/logger";
import type { MongoDBService } from "@/core/mongodb";
import { assertWeekDates, type WeeklyMeals } from "@/providers/shared/ocrSchema";
import type { CornerDayMenu } from "@/providers/shared/provider";
import { enumerateWeekdays, type WeekRange } from "@/providers/shared/scrape";
import type { ProviderConfig, ScheduleEntry } from "@/providers/types";
import { formatDate, parseLocalDate, seoulDate, weekMonday } from "@/utils/date";

type ReadMenu<T> = (article: T, dates: string[], db: MongoDBService) => Promise<WeeklyMeals>;
type FetchList<T> = (page: number) => Promise<T[]>;

interface WeeklyRefreshOptions<T> {
  now?: Date;
  fetchList?: FetchList<T>;
  readMenu?: ReadMenu<T>;
}

interface WeeklyArticle extends WeekRange {
  seq: number;
}

/** Keep the newest revision per operating week, independently of pagination order. */
export function articlesByWeek<T extends WeeklyArticle>(articles: T[]) {
  const weeks = new Map<string, T>();
  for (const article of articles) {
    const monday = weekMonday(article.weekStart);
    const previous = weeks.get(monday);
    if (!previous || article.seq > previous.seq) weeks.set(monday, article);
  }
  return weeks;
}

async function fetchWeeks<T extends WeeklyArticle>(fetchList: FetchList<T>, mondays: string[]) {
  const first = await fetchList(1);
  const weeks = articlesByWeek(first);
  if (mondays.every((monday) => weeks.has(monday))) return weeks;
  try {
    return articlesByWeek(first.concat(await fetchList(2)));
  } catch (error) {
    logger.error("Failed to fetch second menu page, using the first page", error);
    return weeks;
  }
}

async function refreshWeek<T extends WeekRange>(
  db: MongoDBService,
  article: T,
  onlyMissing: boolean,
  readMenu: ReadMenu<T>,
): Promise<number> {
  const dates = enumerateWeekdays(article.weekStart, article.weekEnd);
  let toSave = dates;
  if (onlyMissing) {
    const stored = await db.getStoredDates(dates);
    toSave = dates.filter((date) => !stored.has(date));
  }
  if (!toSave.length) return 0;

  // OCR needs every column even for a one-day backfill. Only an explicit [] means closed.
  const menus = await readMenu(article, dates, db);
  assertWeekDates(menus, dates);
  const entries = new Map(toSave.map((date) => [date, { meals: menus.get(date)! }]));
  return db.saveMeals<CornerDayMenu>(entries, { onlyMissing });
}

/** Refresh this week and next, then fill gaps in the two preceding weeks. */
export function createWeeklyRefresh<T extends WeeklyArticle>(
  config: ProviderConfig,
  fetchArticleList: FetchList<T>,
  readWeek: ReadMenu<T>,
) {
  return async function runWeeklyRefresh(
    db: MongoDBService,
    refreshType: ScheduleEntry["refreshType"],
    {
      now = parseLocalDate(seoulDate()),
      fetchList = fetchArticleList,
      readMenu = readWeek,
    }: WeeklyRefreshOptions<T> = {},
  ): Promise<void> {
    const offsets = refreshType === "all" ? [0, 1, -1, -2] : [0];
    const mondays = offsets.map((offset) => {
      const date = new Date(now);
      date.setDate(now.getDate() + offset * 7);
      return weekMonday(formatDate(date));
    });
    const weeks = await fetchWeeks(fetchList, mondays);
    const log = logger.operation(`${config.id}-refresh`);
    const timer = log.time();
    let changedDays = 0;
    let errorCount = 0;
    let posts = 0;
    for (const monday of mondays) {
      const article = weeks.get(monday);
      if (!article) {
        if (monday === mondays[0]) log.warn(`No ${config.name} article found for the week of ${monday}`);
        continue;
      }
      posts++;
      try {
        changedDays += await refreshWeek(db, article, monday < mondays[0], readMenu);
      } catch (error) {
        errorCount++;
        log.error(`Failed to refresh ${article.weekStart} ~ ${article.weekEnd}`, error);
      }
    }
    timer(`${config.name} refresh: ${changedDays} changed days, ${errorCount}/${posts} failed posts`);
  };
}
