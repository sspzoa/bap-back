import { logger } from "@/core/logger";
import type { MongoDBService } from "@/core/mongodb";
import { assertWeekDates, type WeeklyMeals } from "@/providers/shared/ocrSchema";
import type { CornerDayMenu } from "@/providers/shared/provider";
import { enumerateWeekdays, type WeekRange } from "@/providers/shared/scrape";
import type { ProviderConfig } from "@/providers/types";

type ReadMenu<T> = (article: T, dates: string[], db: MongoDBService) => Promise<WeeklyMeals>;
type FetchList<T> = (page: number) => Promise<T[]>;

export interface WeeklyRefreshOptions<T> {
  now?: Date;
  fetchList?: FetchList<T>;
  readMenu?: ReadMenu<T>;
}

export interface WeekJob<T> {
  article: T;
  onlyMissing?: boolean;
  /** A newer post can supersede individual days of an older weekly image. */
  saveDates?: ReadonlySet<string>;
}

export async function fetchWeeklyArticles<T>(
  fetchList: FetchList<T>,
  needsMore: (first: T[]) => boolean,
): Promise<T[]> {
  const first = await fetchList(1);
  if (!needsMore(first)) return first;
  try {
    return first.concat(await fetchList(2));
  } catch (error) {
    logger.error("Failed to fetch second menu page, using the first page", error);
    return first;
  }
}

async function refreshWeek<T extends WeekRange>(
  db: MongoDBService,
  { article, onlyMissing = false, saveDates }: WeekJob<T>,
  readMenu: ReadMenu<T>,
): Promise<number> {
  const dates = enumerateWeekdays(article.weekStart, article.weekEnd);
  let toSave = saveDates ? dates.filter((date) => saveDates.has(date)) : dates;
  if (onlyMissing) {
    const stored = await db.getStoredDates(toSave);
    toSave = toSave.filter((date) => !stored.has(date));
  }
  if (!toSave.length) return 0;

  // OCR needs every column even for a one-day backfill. Only an explicit [] means closed.
  const menus = await readMenu(article, dates, db);
  assertWeekDates(menus, dates);
  const entries = new Map(toSave.map((date) => [date, { meals: menus.get(date)! }]));
  return db.saveMeals<CornerDayMenu>(entries, { onlyMissing });
}

/** A failed article must not prevent other weeks from being refreshed. */
export async function refreshWeeks<T extends WeekRange>(
  db: MongoDBService,
  config: ProviderConfig,
  jobs: WeekJob<T>[],
  readMenu: ReadMenu<T>,
): Promise<void> {
  const log = logger.operation(`${config.id}-refresh`);
  const timer = log.time();
  let changedDays = 0;
  let errorCount = 0;
  for (const job of jobs) {
    try {
      changedDays += await refreshWeek(db, job, readMenu);
    } catch (error) {
      errorCount++;
      log.error(`Failed to refresh ${job.article.weekStart} ~ ${job.article.weekEnd}`, error);
    }
  }
  timer(`${config.name} refresh: ${changedDays} changed days, ${errorCount}/${jobs.length} failed posts`);
}
