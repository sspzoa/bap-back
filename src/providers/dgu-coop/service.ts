import { logger } from "@/core/logger";
import type { MongoDBService } from "@/core/mongodb";
import { COOP, type CoopSite } from "@/providers/dgu-coop/config";
import { type CoopWeek, fetchClosedFloors, fetchCoopWeek } from "@/providers/dgu-coop/scrape";
import type { CornerDayMenu } from "@/providers/shared/provider";
import type { ScheduleEntry } from "@/providers/types";
import { seoulDate } from "@/utils/date";

type RefreshType = ScheduleEntry["refreshType"];

// The schedulers fire together. Share the download and parsing, but keep independent DB writes.
export function createCoopRefresh(readWeek = fetchCoopWeek, readClosed = fetchClosedFloors) {
  const pending = new Map<RefreshType, ReturnType<typeof load>>();

  async function load(type: RefreshType) {
    const weeks: CoopWeek[] = [];
    const closures = new Map<CoopSite, string>();
    for (const offset of type === "all" ? [0, 1, -1, -2, -3, -4] : [0]) {
      try {
        const week = await readWeek(offset);
        weeks.push(week);
        if (offset === 0 && week.size < Object.keys(COOP).length) {
          const today = seoulDate();
          for (const site of await readClosed(today)) {
            if (!week.has(site)) closures.set(site, today);
          }
        }
      } catch (error) {
        logger.error(`Co-op menu refresh failed (week offset ${offset})`, error);
      }
    }
    return { weeks, closures };
  }

  return async (site: CoopSite, db: MongoDBService, type: RefreshType) => {
    let request = pending.get(type);
    if (!request) {
      request = load(type).finally(() => pending.delete(type));
      pending.set(type, request);
    }
    const menus = new Map<string, CornerDayMenu>();
    const empty = new Map<string, CornerDayMenu>();
    const { weeks, closures } = await request;
    for (const week of weeks) {
      for (const [date, day] of week.get(site) ?? []) {
        if (day.meals.length) menus.set(date, day);
        else empty.set(date, day);
      }
    }
    // Only a confirmed closure can replace a previously published day with an empty menu.
    const closed = closures.get(site);
    if (closed) menus.set(closed, { meals: [] });
    if (menus.size) await db.saveMeals(menus);
    if (empty.size) await db.saveMeals(empty, { onlyMissing: true });
  };
}
