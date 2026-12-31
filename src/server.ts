import { CONFIG } from "@/core/config";
import { logger } from "@/core/logger";
import { PARTNER_AD_DB, PartnerAdStats } from "@/core/partnerAdStats";
import { setupScheduler } from "@/core/scheduler";
import { startServerRuntime } from "@/core/serverLifecycle";
import { createApp } from "@/http/app";
import { createBapMcpHandler } from "@/mcp/handler";
import { sourcesFromProviders } from "@/mcp/server";
import { initializeRegistry } from "@/providers/init";

export async function createServer() {
  logger.info("Starting server initialization");

  try {
    const registry = initializeRegistry();
    const providers = registry.getProviders();
    const statsProvider = providers.find((provider) => provider.config.dbName === PARTNER_AD_DB);
    if (!statsProvider) {
      throw new Error(`Partner ad stats need the existing ${PARTNER_AD_DB} database`);
    }

    const runtime = await startServerRuntime(providers, async (onStop) => {
      const partnerAds = new PartnerAdStats(statsProvider.db);
      await partnerAds.ensureIndexes();
      const mcpHandler = createBapMcpHandler({ sources: sourcesFromProviders(providers) });
      onStop(() => mcpHandler.close());

      const app = createApp({ registry, mcpHandler, partnerAds });
      onStop(async () => {
        if (app.server) await app.stop();
      });
      app.listen(CONFIG.SERVER.PORT);

      for (const provider of providers) {
        const { id, schedule } = provider.config;
        const handle = setupScheduler(id, schedule, (type) => provider.runRefresh(type));
        if (handle) onStop(() => handle.cancel());
      }

      return app;
    });

    const shutdown = async () => {
      process.off("SIGINT", shutdown);
      process.off("SIGTERM", shutdown);
      if (!(await runtime.shutdown())) process.exitCode = 1;
    };

    runtime.app.onStop(() => {
      void shutdown();
    });
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);

    logger.info(`Server running at http://${CONFIG.SERVER.HOST}:${CONFIG.SERVER.PORT}`);
    logger.info(`Registered providers: ${providers.map((provider) => provider.config.id).join(", ")}`);
    return runtime.app;
  } catch (error) {
    logger.error("Server initialization failed", error);
    throw error;
  }
}
