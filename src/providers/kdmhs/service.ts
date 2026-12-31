import { logger } from "@/core/logger";
import { getCachedMealDataOrThrow } from "@/core/mealLookup";
import type { MongoDBService } from "@/core/mongodb";
import { type CafeteriaData, type CafeteriaWeekData, MEAL_IDS } from "@/providers/kdmhs/types";
import { formatDate, parseLocalDate, seoulDate } from "@/utils/date";
import { hasMenu, parseWeekHtml } from "./parse";
import { fetchWeekHtml } from "./scrape";
import { withFoodSearchKeys } from "./search";

/**
 * Sunday of the week that contains 2026-10-28, the first day classified by the
 * retired menu model. The school week runs Sunday–Saturday.
 */
export const RULE_PARSER_BACKFILL_FROM = "2026-10-25";
const RULE_PARSER_BACKFILL_JOB = "kdmhs-rule-parser-since-2026-10-28";

interface KdmhsJob {
  _id: string;
  completedAt: Date;
}

function startOfWeek(date: Date): Date {
  const start = new Date(date);
  start.setDate(date.getDate() - date.getDay());
  start.setHours(0, 0, 0, 0);
  return start;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(date.getDate() + days);
  return next;
}

/** Previous, current, and next school weeks. The one-time backfill also walks forward from 2026-10-25. */
export function kdmhsAllWeekAnchors(today: Date, backfillPending: boolean): string[] {
  const thisWeek = startOfWeek(today);
  const nextWeek = addDays(thisWeek, 7);
  const anchors = new Set<string>([formatDate(addDays(thisWeek, -7)), formatDate(thisWeek), formatDate(nextWeek)]);

  if (backfillPending) {
    for (
      let cursor = parseLocalDate(RULE_PARSER_BACKFILL_FROM);
      cursor.getTime() <= nextWeek.getTime();
      cursor = addDays(cursor, 7)
    ) {
      anchors.add(formatDate(cursor));
    }
  }

  return [...anchors].sort();
}

/** A partial page can omit an entire meal, just its photo, or just its menu. */
function mergeStoredMeals(parsed: CafeteriaData, stored: CafeteriaData | undefined): CafeteriaData {
  if (!stored) return parsed;
  const next = { ...parsed };
  for (const id of MEAL_IDS) {
    const previous = stored[id];
    if (!previous) continue;
    const current = parsed[id];
    next[id] = {
      ...(hasMenu(current) ? current : previous),
      image: current.image || previous.image,
      kcal: current.kcal || previous.kcal,
    };
  }
  return next;
}

async function isBackfillDone(db: MongoDBService): Promise<boolean> {
  const job = await db.getDb().collection<KdmhsJob>("kdmhs_jobs").findOne({ _id: RULE_PARSER_BACKFILL_JOB });
  return job !== null;
}

async function markBackfillDone(db: MongoDBService): Promise<void> {
  await db
    .getDb()
    .collection<KdmhsJob>("kdmhs_jobs")
    .updateOne({ _id: RULE_PARSER_BACKFILL_JOB }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
}

/** Photo refresh: update today's image and kcal from the HTML, keeping stored menus. */
export async function refreshTodayImages(
  db: MongoDBService,
  date: string,
  fetchHtml: typeof fetchWeekHtml = fetchWeekHtml,
): Promise<void> {
  const stored = await db.getMealData<CafeteriaData>(date);
  if (!stored) {
    logger.warn(`KDMHS photo refresh skipped for ${date}: no stored menu yet`);
    return;
  }

  const day = parseWeekHtml(await fetchHtml(date), date, "photos")[date];
  if (!day) {
    logger.warn(`KDMHS photo refresh skipped for ${date}: date missing from the school page`);
    return;
  }

  const next = mergeStoredMeals(day, stored);
  const changed = MEAL_IDS.some((id) => next[id].image !== stored[id]?.image || next[id].kcal !== stored[id]?.kcal);
  if (changed) {
    await db.saveMealData(date, withFoodSearchKeys(next));
  }
  logger.info(`KDMHS photo refresh for ${date}: ${changed ? "updated" : "no changes"}`);
}

export async function getWeekMealData(
  db: MongoDBService,
  dateKey: string,
  fetchHtml: typeof fetchWeekHtml = fetchWeekHtml,
): Promise<CafeteriaWeekData> {
  const timer = logger.operation("parse-meal", dateKey).time();
  const weekData = parseWeekHtml(await fetchHtml(dateKey), dateKey, "published");
  const dates = Object.keys(weekData);
  const stored = await db.getMealsByDates<CafeteriaData>(dates);

  const entries = new Map(
    dates.map((date) => {
      weekData[date] = mergeStoredMeals(weekData[date], stored.get(date));
      return [date, withFoodSearchKeys(weekData[date])];
    }),
  );
  const saved = await db.saveMeals(entries);
  timer(`Parsed ${dates.length} days, saved ${saved} changes`);
  return weekData;
}

export async function getCafeteriaData(db: MongoDBService, dateParam: string): Promise<CafeteriaData> {
  return getCachedMealDataOrThrow<CafeteriaData>(db, dateParam);
}

export async function runKdmhsRefresh(
  db: MongoDBService,
  refreshType: "today" | "all",
  options?: { now?: Date; fetchHtml?: typeof fetchWeekHtml },
): Promise<void> {
  const refreshLogger = logger.operation("kdmhs-refresh");
  const timer = refreshLogger.time();
  const fetchHtml = options?.fetchHtml ?? fetchWeekHtml;

  try {
    refreshLogger.info(`Starting KDMHS cafeteria data refresh (${refreshType})`);

    const today = seoulDate(options?.now);
    // "today" slots only pick up meal photos for the current day; menus refresh on "all".
    if (refreshType === "today") {
      await refreshTodayImages(db, today, fetchHtml);
      timer("KDMHS photo refresh completed");
      return;
    }

    const backfillPending = !(await isBackfillDone(db));
    const weekAnchors = kdmhsAllWeekAnchors(parseLocalDate(today), backfillPending);
    refreshLogger.info(
      `KDMHS weeks ${weekAnchors.join(", ")}${backfillPending ? " (includes rule-parser backfill)" : ""}`,
    );

    let successCount = 0;
    let errorCount = 0;

    for (const weekAnchor of weekAnchors) {
      try {
        const weekData = await getWeekMealData(db, weekAnchor, fetchHtml);
        refreshLogger.info(`✓ Parsed week ${weekAnchor} (${Object.keys(weekData).length} days)`);
        successCount++;
      } catch (error) {
        errorCount++;
        refreshLogger.error(`✗ Failed week ${weekAnchor}`, error);
      }
    }

    if (backfillPending && errorCount === 0) {
      await markBackfillDone(db);
      refreshLogger.info("KDMHS rule-parser backfill completed");
    }

    timer(`KDMHS refresh completed (${refreshType}): ${successCount} success, ${errorCount} errors`);
  } catch (error) {
    refreshLogger.error("KDMHS cafeteria refresh failed", error);
    throw error;
  }
}
