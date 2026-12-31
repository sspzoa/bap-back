import { logger } from "@/core/logger";
import type { ScheduleEntry } from "@/providers/types";

type RefreshType = ScheduleEntry["refreshType"];

export interface SchedulerHandle {
  /** Prevent future runs and wait for any writes already in progress. */
  cancel(): Promise<void>;
}

const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;

export function nextRefresh(schedule: readonly ScheduleEntry[], now: Date) {
  // The weekly calendar is always in Seoul, even when the machine runs in UTC.
  const nowMs = now.getTime();
  const seoul = new Date(nowMs + KST_OFFSET_MS);
  const sunday = Math.floor((nowMs + KST_OFFSET_MS) / DAY_MS) * DAY_MS - seoul.getUTCDay() * DAY_MS - KST_OFFSET_MS;
  let next: { at: Date; refreshType: RefreshType } | undefined;
  for (const { day, hour, minute, refreshType } of schedule) {
    let time = sunday + day * DAY_MS + (hour * 60 + minute) * 60_000;
    if (time <= nowMs) time += 7 * DAY_MS;
    if (!next || time < next.at.getTime()) next = { at: new Date(time), refreshType };
  }
  return next;
}

export function setupScheduler(
  providerId: string,
  schedule: readonly ScheduleEntry[],
  refreshFn: (type: RefreshType) => Promise<void>,
): SchedulerHandle | null {
  if (schedule.length === 0) return null;

  let timer: ReturnType<typeof setTimeout>;
  let cancelled = false;
  let running: Promise<void> | undefined;

  async function runRefresh(type: RefreshType, reason: "Initial" | "Scheduled") {
    try {
      await refreshFn(type);
    } catch (error) {
      logger.error(`[${providerId}] ${reason} refresh failed`, error);
    }
  }

  function startRefresh(type: RefreshType, reason: "Initial" | "Scheduled") {
    if (cancelled) return;
    if (running) {
      logger.warn(`[${providerId}] Skipping refresh because a refresh is already running`);
      return;
    }

    running = runRefresh(type, reason).finally(() => {
      running = undefined;
    });
    return running;
  }

  function scheduleNextRun() {
    if (cancelled) return;

    const now = new Date();
    const next = nextRefresh(schedule, now);
    if (!next) return;

    logger.info(
      `[${providerId}] Next refresh: ${next.at.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} (${next.refreshType})`,
    );

    timer = setTimeout(async () => {
      await startRefresh(next.refreshType, "Scheduled");
      scheduleNextRun();
    }, next.at.getTime() - now.getTime());
  }

  scheduleNextRun();
  void startRefresh("all", "Initial");

  return {
    async cancel() {
      cancelled = true;
      clearTimeout(timer);
      await running;
    },
  };
}
