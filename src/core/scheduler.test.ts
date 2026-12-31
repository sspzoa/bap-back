import { describe, expect, mock, test, vi } from "bun:test";
import { nextRefresh, setupScheduler } from "@/core/scheduler";
import { KDMHS_CONFIG } from "@/providers/kdmhs/config";

describe("weekly scheduler", () => {
  test("uses weekend and weekday times, including the rollover at an exact scheduled minute", () => {
    const { schedule } = KDMHS_CONFIG;
    expect(schedule).toHaveLength(49);
    expect(nextRefresh(schedule, new Date("2026-12-26T11:49:59+09:00"))).toEqual({
      at: new Date("2026-12-26T11:50:00+09:00"),
      refreshType: "today",
    });
    expect(nextRefresh(schedule, new Date("2026-12-27T21:00:00+09:00"))).toEqual({
      at: new Date("2026-12-28T03:00:00+09:00"),
      refreshType: "all",
    });
    expect(nextRefresh(schedule, new Date("2026-12-28T09:00:00+09:00"))).toEqual({
      at: new Date("2026-12-28T12:40:00+09:00"),
      refreshType: "today",
    });
  });

  test("empty schedules start no job", () => {
    const refresh = mock(async () => {});
    expect(setupScheduler("test", [], refresh)).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  test("skips overlapping refreshes and never restarts a cancelled timer", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T06:29:00+09:00") });
    try {
      const initial = Promise.withResolvers<void>();
      const scheduled = Promise.withResolvers<void>();
      const refresh = mock((type: string) => (type === "all" ? initial.promise : scheduled.promise));
      const handle = setupScheduler("test", KDMHS_CONFIG.schedule, refresh);
      vi.advanceTimersByTime(60_000);
      expect(refresh.mock.calls).toEqual([["all"]]);

      initial.resolve();
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      vi.advanceTimersToNextTimer();
      expect(refresh.mock.calls).toEqual([["all"], ["today"]]);

      const closing = handle?.cancel();
      scheduled.resolve();
      await closing;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
