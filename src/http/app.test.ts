import { describe, expect, test } from "bun:test";
import { MealNotFoundError } from "@/core/errors";
import type { MongoDBService } from "@/core/mongodb";
import type { PartnerAdDailyEvent, PartnerAdRecorder } from "@/core/partnerAdStats";
import { APP_VERSION } from "@/core/version";
import { createApp } from "@/http/app";
import { ProviderRegistry } from "@/providers/registry";
import type { MealProvider, ProviderConfig } from "@/providers/types";
import { seoulDate } from "@/utils/date";

function fakeProvider(id: string, overrides: Partial<MealProvider> = {}): MealProvider {
  const config: ProviderConfig = {
    id,
    name: id,
    basePath: `/${id}`,
    dbName: id,
    collection: "meal_data",
    schedule: [],
    presentation: {
      id,
      name: id,
      schoolName: id,
      basePath: `/${id}`,
      description: id,
      keywords: [id],
      features: { foodSearch: Boolean(overrides.searchFood) },
      meals: [
        {
          id: "lunch",
          title: "점심",
          operatingHours: null,
          icon: "/icon/lunch.svg",
          background: "/img/lunch.svg",
          activeUntilHour: 14,
        },
      ],
    },
  };

  return {
    config,
    db: {} as MongoDBService,
    init: async () => {},
    shutdown: async () => {},
    getMealData: async () => ({
      meals: [
        {
          id: "lunch",
          title: "점심",
          operatingHours: null,
          kcal: 800,
          image: null,
          groups: [{ id: "regular", label: null, price: null, items: ["밥"] }],
        },
      ],
    }),
    getStats: async () => ({ totalMealData: 3, lastUpdated: new Date("2026-08-25T00:00:00.000Z") }),
    runRefresh: async () => {},
    ...overrides,
  };
}

function testApp(
  providers: MealProvider[] = [fakeProvider("kdmhs"), fakeProvider("dgu")],
  partnerAds?: PartnerAdRecorder,
) {
  const registry = new ProviderRegistry();
  for (const provider of providers) {
    registry.register(provider);
  }

  return createApp({
    registry,
    partnerAds,
    mcpHandler: {
      fetch: async (request) => {
        const body = await request.text();
        return new Response(body || "mcp-ok", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  });
}

async function json(app: ReturnType<typeof createApp>, path: string, init?: RequestInit) {
  const response = await app.handle(new Request(`http://localhost${path}`, init));
  return { response, body: await response.json() };
}

describe("Elysia app", () => {
  test("GET / returns the catalog envelope", async () => {
    const { response, body } = await json(testApp(), "/");

    expect(response.status).toBe(200);
    expect(body.message).toBe("api.밥.net");
    expect(body.requestId).toEqual(expect.any(String));
    expect(body.providers.map((site: { id: string }) => site.id)).toEqual(["kdmhs", "dgu"]);
  });

  test("GET /:provider/health returns stats", async () => {
    const { response, body } = await json(testApp(), "/kdmhs/health");

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.database.connected).toBe(true);
    expect(body.database.totalMealData).toBe(3);
    expect(body.database.lastUpdated).toBe("2026-08-25T00:00:00.000Z");
  });

  test("GET /:provider/:date returns the day menu", async () => {
    const { response, body } = await json(testApp(), "/kdmhs/2026-08-25");

    expect(response.status).toBe(200);
    expect(body.date).toBe("2026-08-25");
    expect(body.data.meals[0].groups[0].items).toEqual(["밥"]);
  });

  test("GET /:provider/:date maps domain 404s", async () => {
    const app = testApp([
      fakeProvider("kdmhs", {
        getMealData: async () => {
          throw new MealNotFoundError();
        },
      }),
    ]);
    const { response, body } = await json(app, "/kdmhs/2026-08-25");

    expect(response.status).toBe(404);
    expect(body.error).toBe("식단 정보가 없어요");
  });

  test("GET /:provider/:date rejects an impossible calendar date", async () => {
    const { response, body } = await json(testApp(), "/kdmhs/2026-13-40");

    expect(response.status).toBe(400);
    expect(body.error).toBe("Invalid date format");
  });

  test("GET /:provider/search/:food passes decoded food directly to the provider", async () => {
    const app = testApp([
      fakeProvider("kdmhs", {
        searchFood: async (foodName) => ({
          foodName,
          matchedMenu: "김치전",
          image: "https://example.com/kimchi.jpg",
          date: "2026-08-20",
          mealType: "lunch",
          section: "regular",
        }),
      }),
    ]);
    const { response, body } = await json(app, "/kdmhs/search/김치전");

    expect(response.status).toBe(200);
    expect(body.foodName).toBe("김치전");
    expect(body.image).toContain("kimchi");
  });

  test("search distinguishes unsupported providers from a missing match", async () => {
    const app = testApp([fakeProvider("sample", { searchFood: async () => null }), fakeProvider("other")]);
    const missing = await json(app, "/sample/search/김치전");
    const unsupported = await json(app, "/other/search/김치전");
    expect(missing.response.status).toBe(404);
    expect(missing.body.error).toBe("해당 메뉴를 찾을 수 없어요");
    expect(unsupported.response.status).toBe(404);
    expect(unsupported.body.error).toBe("Endpoint not found");
  });

  test("disallowed origins cannot inherit the MCP policy on public routes", async () => {
    const app = testApp();
    for (const method of ["OPTIONS", "GET"]) {
      const headers = { Origin: "https://example.com", "Access-Control-Request-Method": "GET" };
      const response = await app.handle(new Request("http://localhost/", { method, headers }));
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      const mcp = await app.handle(new Request("http://localhost/mcp", { method, headers }));
      expect(mcp.headers.get("access-control-allow-origin")).toBe(headers.Origin);
      expect(mcp.headers.get("access-control-expose-headers")).toContain("Mcp-Session-Id");
      if (method === "OPTIONS") {
        expect(mcp.status).toBe(204);
        expect(mcp.headers.get("access-control-allow-methods")).toContain("DELETE");
      }
    }
  });

  test("unknown provider is 404", async () => {
    const { response, body } = await json(testApp(), "/missing/health");

    expect(response.status).toBe(404);
    expect(body.error).toBe("Endpoint not found");
  });

  test("unmatched paths have a fresh error envelope even before a route is resolved", async () => {
    const app = testApp();
    const first = await json(app, "/2026-08-25");
    const second = await json(app, "/health");
    expect(first.response.status).toBe(404);
    expect(first.body.requestId).not.toBe("unknown");
    expect(first.body.requestId).not.toBe(second.body.requestId);
    expect(Number.isFinite(Date.parse(first.body.timestamp))).toBe(true);
  });

  test("GET /changelog returns HTML", async () => {
    const response = await testApp().handle(new Request("http://localhost/changelog"));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain("Changelog");
  });

  test("GET /docs serves Scalar and the generated spec", async () => {
    const app = testApp();
    const docs = await app.handle(new Request("http://localhost/docs"));
    const specResponse = await app.handle(new Request("http://localhost/docs/openapi.json"));
    const spec = await specResponse.json();

    expect(docs.status).toBe(200);
    expect(await docs.text()).toMatch(/scalar/i);
    expect(specResponse.status).toBe(200);
    expect(spec.info.title).toBe("밥.net API");
    expect(spec.info.version).toBe(APP_VERSION);
    const presentation = spec.components.schemas.SitePresentation;
    for (const field of ["webPath", "seoTitle"]) {
      expect(presentation.properties[field].type).toBe("string");
      expect(presentation.required).not.toContain(field);
    }
    expect(spec.paths["/"]).toBeDefined();
    expect(spec.paths["/changelog"]).toBeDefined();
    expect(spec.paths["/{provider}/{date}"]).toBeDefined();
    expect(spec.paths["/{provider}/search/{food}"]).toBeDefined();
    expect(spec.paths["/{provider}/health"]).toBeDefined();
    expect(spec.paths["/mcp"]).toBeDefined();
    expect(spec.paths["/partner-ads/events"]).toBeDefined();
    expect(spec.paths["/c/hit"]).toBeUndefined();
  });

  test("POST /partner-ads/events records one daily counter and ignores bots", async () => {
    const recorded: PartnerAdDailyEvent[] = [];
    const app = testApp([fakeProvider("kdmhs")], {
      record: async (event) => {
        recorded.push(event);
      },
    });
    const browser = {
      Origin: "https://xn--rh3b.net",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0",
      "Content-Type": "text/plain;charset=UTF-8",
    };

    const accepted = await app.handle(
      new Request("http://localhost/partner-ads/events", {
        method: "POST",
        headers: browser,
        body: JSON.stringify({ siteId: "kdmhs", slot: "mobile-lunch", type: "impression" }),
      }),
    );
    const bot = await app.handle(
      new Request("http://localhost/partner-ads/events", {
        method: "POST",
        headers: { ...browser, "User-Agent": "curl/8.0" },
        body: JSON.stringify({ siteId: "kdmhs", slot: "pc", type: "click" }),
      }),
    );
    const invalid = await app.handle(
      new Request("http://localhost/partner-ads/events", {
        method: "POST",
        headers: browser,
        body: JSON.stringify({ siteId: "kdmhs", slot: "mobile-breakfast", type: "click" }),
      }),
    );
    const neutral = await app.handle(
      new Request("http://localhost/c/hit", {
        method: "POST",
        headers: browser,
        body: JSON.stringify({ siteId: "kdmhs", slot: "pc", type: "click" }),
      }),
    );

    expect(accepted.status).toBe(204);
    expect(accepted.headers.get("access-control-allow-origin")).toBe("https://xn--rh3b.net");
    expect(bot.status).toBe(204);
    expect(invalid.status).toBe(400);
    expect(neutral.status).toBe(204);
    expect(recorded).toEqual([
      { siteId: "kdmhs", date: seoulDate(new Date()), slot: "mobile-lunch", type: "impression" },
      { siteId: "kdmhs", date: seoulDate(new Date()), slot: "pc", type: "click" },
    ]);
  });

  test("POST /mcp forwards the raw body", async () => {
    const { response, body } = await json(testApp(), "/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"jsonrpc":"2.0"}',
    });

    expect(response.status).toBe(200);
    expect(body).toEqual({ jsonrpc: "2.0" });
  });

  test("CORS reflects an allowed frontend origin", async () => {
    const response = await testApp().handle(
      new Request("http://localhost/", {
        headers: { Origin: "http://localhost:3000" },
      }),
    );

    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
  });

  test("MCP CORS allows any origin", async () => {
    const response = await testApp().handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: {
          Origin: "https://example.com",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
    );

    expect(response.headers.get("access-control-allow-origin")).toBe("https://example.com");
  });
});
