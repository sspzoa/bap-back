import { openapi } from "@elysiajs/openapi";
import { Elysia, status, t } from "elysia";
import { catalogSite } from "@/core/catalog";
import { loadChangelogMarkdown, renderChangelogHtml } from "@/core/changelog";
import { decidePartnerAdEvent } from "@/core/partnerAdEvent";
import type { PartnerAdRecorder } from "@/core/partnerAdStats";
import { allowedFrontendOrigins } from "@/http/cors";
import { apiModels, CatalogResponse, ErrorResponse, HealthResponse, MealResponse, SearchResponse } from "@/http/models";
import { openapiInfo, openapiServers, openapiTags, routeDetails } from "@/http/openapi";
import { requestContext } from "@/http/request";
import type { ProviderRegistry } from "@/providers/registry";
import type { MealProvider } from "@/providers/types";
import { isValidDate } from "@/utils/date";

export interface McpFetchHandler {
  fetch(request: Request): Response | Promise<Response>;
}

export interface AppDeps {
  registry: ProviderRegistry;
  mcpHandler: McpFetchHandler;
  partnerAds?: PartnerAdRecorder;
}

function requireProvider(registry: ProviderRegistry, id: string, requestId: string, timestamp: string): MealProvider {
  const provider = registry.findById(id);
  if (!provider) {
    throw status(404, { requestId, timestamp, error: "Endpoint not found" });
  }
  return provider;
}

export function createApp({ registry, mcpHandler, partnerAds }: AppDeps) {
  const origins = allowedFrontendOrigins();
  const catalog = registry.getProviders().map(({ config }) => catalogSite(config.presentation));
  const details = routeDetails(catalog);
  const recordPartnerAdEvent = async (
    request: Request,
    requestId: string,
    timestamp: string,
    set: { status?: number | string },
  ) => {
    const decision = decidePartnerAdEvent({
      raw: await request.text(),
      origin: request.headers.get("origin"),
      userAgent: request.headers.get("user-agent"),
      origins,
      mealsFor: (siteId) => registry.findById(siteId)?.config.presentation.meals ?? null,
    });

    if (!decision.event) {
      if (decision.error) {
        set.status = decision.status;
        return { requestId, timestamp, error: decision.error };
      }

      set.status = 204;
      return null;
    }

    if (!partnerAds) {
      set.status = 503;
      return { requestId, timestamp, error: "Partner ad stats are unavailable" };
    }

    await partnerAds.record(decision.event);
    set.status = 204;
    return null;
  };

  return new Elysia({ name: "bap-api" })
    .use(requestContext(origins))
    .model(apiModels)
    .use(
      openapi({
        path: "/docs",
        specPath: "/docs/openapi.json",
        provider: "scalar",
        documentation: {
          info: openapiInfo(catalog),
          servers: openapiServers(),
          tags: openapiTags,
        },
      }),
    )
    .get(
      "/",
      ({ requestId, timestamp }) => ({
        requestId,
        timestamp,
        message: "api.밥.net",
        providers: catalog,
      }),
      {
        response: { 200: CatalogResponse },
        detail: details.getCatalog,
      },
    )
    .get(
      "/changelog",
      async ({ set }) => {
        set.headers["content-type"] = "text/html; charset=utf-8";
        return renderChangelogHtml(await loadChangelogMarkdown());
      },
      {
        response: t.String(),
        detail: details.getChangelog,
      },
    )
    .post(
      "/partner-ads/events",
      ({ request, requestId, timestamp, set }) => recordPartnerAdEvent(request, requestId, timestamp, set),
      {
        parse: "none",
        detail: details.recordPartnerAdEvent,
      },
    )
    .post(
      "/c/hit",
      ({ request, requestId, timestamp, set }) => recordPartnerAdEvent(request, requestId, timestamp, set),
      {
        parse: "none",
        detail: { hide: true },
      },
    )
    .get("/openapi.json", ({ redirect }) => redirect("/docs/openapi.json"), {
      detail: { hide: true },
    })
    .guard({ params: t.Object({ provider: t.String() }) }, (app) =>
      app
        .resolve(({ params, requestId, timestamp }) => ({
          mealProvider: requireProvider(registry, params.provider, requestId, timestamp),
        }))
        .get(
          "/:provider/health",
          async ({ mealProvider, requestId, timestamp }) => {
            const stats = await mealProvider.getStats();
            return {
              requestId,
              timestamp,
              status: "ok",
              database: {
                connected: true,
                totalMealData: stats.totalMealData,
                lastUpdated: stats.lastUpdated?.toISOString() ?? null,
              },
            };
          },
          {
            response: {
              200: HealthResponse,
              404: ErrorResponse,
            },
            detail: details.getHealth,
          },
        )
        .get(
          "/:provider/search/:food",
          async ({ mealProvider, params, requestId, timestamp }) => {
            if (!mealProvider.searchFood) {
              throw status(404, { requestId, timestamp, error: "Endpoint not found" });
            }
            const match = await mealProvider.searchFood(params.food);
            if (!match) {
              throw status(404, { requestId, timestamp, error: "해당 메뉴를 찾을 수 없어요" });
            }
            return { requestId, timestamp, ...match };
          },
          {
            params: t.Object({
              provider: t.String(),
              food: t.String({ minLength: 1, examples: ["김치전"] }),
            }),
            response: {
              200: SearchResponse,
              404: ErrorResponse,
            },
            detail: details.searchFood,
          },
        )
        .get(
          "/:provider/:date",
          async ({ mealProvider, params, requestId, timestamp }) => {
            if (!isValidDate(params.date)) {
              throw status(400, { requestId, timestamp, error: "Invalid date format" });
            }

            const data = await mealProvider.getMealData(params.date);
            return { requestId, timestamp, date: params.date, data };
          },
          {
            params: t.Object({
              provider: t.String({
                description: "프로바이더 id (`basePath`에서 슬래시를 뺀 값)",
                examples: catalog.map(({ id }) => id),
              }),
              date: t.String({
                format: "date",
                pattern: "^\\d{4}-\\d{2}-\\d{2}$",
                description: "조회할 날짜 (`YYYY-MM-DD`, KST)",
                error: "Invalid date format",
              }),
            }),
            response: {
              200: MealResponse,
              400: ErrorResponse,
              404: ErrorResponse,
            },
            detail: details.getMeals,
          },
        ),
    )
    .post("/mcp", ({ request }) => mcpHandler.fetch(request), {
      parse: "none",
      detail: details.mcp,
    })
    .get("/mcp", ({ request }) => mcpHandler.fetch(request), {
      parse: "none",
      detail: { hide: true },
    })
    .delete("/mcp", ({ request }) => mcpHandler.fetch(request), {
      parse: "none",
      detail: { hide: true },
    });
}
