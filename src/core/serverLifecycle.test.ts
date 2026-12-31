import { describe, expect, mock, spyOn, test } from "bun:test";
import { logger } from "@/core/logger";
import { setupScheduler } from "@/core/scheduler";
import { startServerRuntime } from "@/core/serverLifecycle";

function provider() {
  return { init: mock(async () => {}), shutdown: mock(async () => {}) };
}

describe("server lifecycle", () => {
  test("rolls back even a partially initialized provider without touching later providers", async () => {
    const first = provider();
    const partial = provider();
    const unused = provider();
    const start = mock(async () => {});
    partial.init.mockRejectedValue(new Error("index build failed"));

    await expect(startServerRuntime([first, partial, unused], start)).rejects.toThrow("index build failed");

    expect(first.shutdown).toHaveBeenCalledTimes(1);
    expect(partial.shutdown).toHaveBeenCalledTimes(1);
    expect(unused.init).not.toHaveBeenCalled();
    expect(unused.shutdown).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  test("releases handlers and providers if startup fails after registration", async () => {
    const db = provider();
    const close = mock(async () => {});

    const startup = startServerRuntime([db], async (onStop) => {
      onStop(close);
      throw new Error("listen failed");
    });

    await expect(startup).rejects.toThrow("listen failed");
    expect(close).toHaveBeenCalledTimes(1);
    expect(db.shutdown).toHaveBeenCalledTimes(1);
  });

  test("shuts down once and waits for active requests and refreshes before disconnecting", async () => {
    const db = provider();
    const request = Promise.withResolvers<void>();
    const refresh = Promise.withResolvers<void>();
    const endStream = mock(async () => request.resolve());

    const runtime = await startServerRuntime([db], async (onStop) => {
      onStop(() => request.promise);
      onStop(endStream);
      const handle = setupScheduler(
        "test",
        [{ day: 0, hour: 3, minute: 0, refreshType: "all" }],
        () => refresh.promise,
      );
      if (!handle) throw new Error("Missing scheduler");
      onStop(() => handle.cancel());
    });

    const closing = runtime.shutdown();
    expect(runtime.shutdown()).toBe(closing);
    expect(endStream).toHaveBeenCalledTimes(1);
    await request.promise;
    await Bun.sleep(0);
    expect(db.shutdown).not.toHaveBeenCalled();

    refresh.resolve();
    expect(await closing).toBe(true);
    expect(db.shutdown).toHaveBeenCalledTimes(1);
  });

  test("a failed handler or database close does not prevent other cleanup", async () => {
    const broken = provider();
    const other = provider();
    const close = mock(async () => {});
    broken.shutdown.mockRejectedValue(new Error("database failed"));
    const runtime = await startServerRuntime([broken, other], async (onStop) => {
      onStop(() => {
        throw new Error("handler failed");
      });
      onStop(close);
    });

    const log = spyOn(logger, "error").mockImplementation(() => {});
    try {
      expect(await runtime.shutdown()).toBe(false);
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
    expect(close).toHaveBeenCalledTimes(1);
    expect(other.shutdown).toHaveBeenCalledTimes(1);
  });
});
