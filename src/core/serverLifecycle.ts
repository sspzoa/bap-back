import { logger } from "@/core/logger";
import type { MealProvider } from "@/providers/types";

type Stop = () => Promise<unknown>;

/** Start request handlers and refresh jobs only after all providers are ready. */
export async function startServerRuntime<T>(
  providers: readonly Pick<MealProvider, "init" | "shutdown">[],
  start: (onStop: (stop: Stop) => void) => Promise<T>,
) {
  const disconnects: Stop[] = [];
  const drains: Stop[] = [];
  let closing: Promise<boolean> | undefined;

  async function close() {
    logger.info("Shutting down server");
    let success = true;
    const attempt = async (stop: Stop) => {
      try {
        await stop();
      } catch (error) {
        success = false;
        logger.error("Error during server shutdown", error);
      }
    };

    // MCP streams must close while HTTP drains. Keep DBs available for in-flight requests and writes.
    await Promise.all(drains.map(attempt));
    await Promise.all(disconnects.map(attempt));
    if (success) logger.info("Server shutdown complete");
    return success;
  }

  try {
    for (const provider of providers) {
      // An index build can fail after the connection was established.
      disconnects.push(() => provider.shutdown());
      await provider.init();
    }

    const app = await start((stop) => drains.push(stop));
    return {
      app,
      shutdown() {
        closing ??= close();
        return closing;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
