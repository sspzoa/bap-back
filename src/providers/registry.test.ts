import { describe, expect, test } from "bun:test";
import type { MongoDBService } from "@/core/mongodb";
import { ProviderRegistry } from "@/providers/registry";
import type { MealProvider, ProviderConfig } from "@/providers/types";

function fakeProvider(id: string, basePath: string): MealProvider {
  const config: ProviderConfig = {
    id,
    name: id,
    basePath,
    dbName: id,
    collection: "meal_data",
    schedule: [],
    presentation: {
      id,
      name: id,
      schoolName: id,
      basePath,
      description: id,
      keywords: [],
      features: { foodSearch: false },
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
    getMealData: async () => ({ meals: [] }),
    getStats: async () => ({ totalMealData: 0, lastUpdated: null }),
    runRefresh: async () => {},
  };
}

describe("ProviderRegistry path matching", () => {
  function registry() {
    const reg = new ProviderRegistry();
    reg.register(fakeProvider("kdmhs", "/kdmhs"));
    reg.register(fakeProvider("dgu", "/dgu"));
    return reg;
  }

  test("finds a provider by id", () => {
    const reg = registry();
    expect(reg.findById("kdmhs")?.config.id).toBe("kdmhs");
    expect(reg.findById("missing")).toBeUndefined();
  });

  test("matches each provider only by its own basePath", () => {
    const reg = registry();
    expect(reg.findByPath("/kdmhs/2026-08-20")?.config.id).toBe("kdmhs");
    expect(reg.findByPath("/kdmhs/health")?.config.id).toBe("kdmhs");
    expect(reg.findByPath("/kdmhs/search/김치전")?.config.id).toBe("kdmhs");
    expect(reg.findByPath("/dgu/2026-08-20")?.config.id).toBe("dgu");
    expect(reg.findByPath("/dgu/health")?.config.id).toBe("dgu");
  });

  test("does not treat root paths as a default provider", () => {
    const reg = registry();
    expect(reg.findByPath("/2026-08-20")).toBeUndefined();
    expect(reg.findByPath("/health")).toBeUndefined();
    expect(reg.findByPath("/search/김치전")).toBeUndefined();
  });

  test("strips the matching prefix from subPath", () => {
    const reg = registry();
    const kdmhs = reg.findByPath("/kdmhs/2026-08-20");
    const dgu = reg.findByPath("/dgu/2026-08-20");
    if (!kdmhs || !dgu) {
      throw new Error("expected providers");
    }

    expect(reg.getSubPath(kdmhs, "/kdmhs/2026-08-20")).toBe("/2026-08-20");
    expect(reg.getSubPath(kdmhs, "/kdmhs/search/김치전")).toBe("/search/김치전");
    expect(reg.getSubPath(kdmhs, "/kdmhs")).toBe("/");
    expect(reg.getSubPath(dgu, "/dgu/health")).toBe("/health");
  });
});

describe("ProviderRegistry registration", () => {
  test("rejects duplicate ids and routes that disagree with the catalog", () => {
    const reg = new ProviderRegistry();
    reg.register(fakeProvider("sample", "/sample"));
    expect(() => reg.register(fakeProvider("sample", "/sample"))).toThrow("Duplicate");
    expect(() => reg.register(fakeProvider("other", "/wrong"))).toThrow("basePath");
    const mismatch = fakeProvider("other", "/other");
    mismatch.config.presentation.id = "wrong";
    expect(() => reg.register(mismatch)).toThrow("Inconsistent");
    expect(reg.getProviders()).toHaveLength(1);
  });

  test.each([
    "",
    "/",
    "campus/food",
    "//example.com",
    "/campus/",
    "/campus//food",
    "/campus/../food",
    "/campus/%2F",
    "/campus?food",
    "/campus#food",
    "/docs",
    "/_next/static",
    "/IMG/food",
    "/c/test/wide",
    "/opengraph-image",
  ])("rejects invalid or reserved webPath %s", (webPath) => {
    const reg = new ProviderRegistry();
    const provider = fakeProvider("sample", "/sample");
    provider.config.presentation.webPath = webPath;
    expect(() => reg.register(provider)).toThrow("webPath");
    expect(reg.getProviders()).toHaveLength(0);
  });

  test("the API prefix fallback and custom web paths share a namespace", () => {
    const reg = new ProviderRegistry();
    reg.register(fakeProvider("sample", "/sample"));
    const provider = fakeProvider("other", "/other");
    provider.config.presentation.webPath = "/sample";
    expect(() => reg.register(provider)).toThrow("Duplicate webPath");
    provider.config.presentation.webPath = "/north-hall/Floor_2";
    reg.register(provider);
    const duplicate = fakeProvider("third", "/third");
    duplicate.config.presentation.webPath = provider.config.presentation.webPath;
    expect(() => reg.register(duplicate)).toThrow("Duplicate webPath");
    expect(reg.findByPath("/other/health")).toBe(provider);
    expect(reg.findByPath("/north-hall/Floor_2")).toBeUndefined();
  });

  test("the default path cannot use a reserved root and SEO titles cannot be blank", () => {
    const reg = new ProviderRegistry();
    expect(() => reg.register(fakeProvider("docs", "/docs"))).toThrow("webPath");
    const provider = fakeProvider("sample", "/sample");
    provider.config.presentation.seoTitle = "   ";
    expect(() => reg.register(provider)).toThrow("seoTitle");
  });

  test("advertised search must match the implementation", () => {
    const reg = new ProviderRegistry();
    const provider = fakeProvider("sample", "/sample");
    provider.config.presentation.features.foodSearch = true;
    expect(() => reg.register(provider)).toThrow("foodSearch");
    provider.searchFood = async () => null;
    reg.register(provider);
    expect(reg.findById("sample")).toBe(provider);
  });
});

test("rejects missing or duplicate meal slots before a provider can appear in the catalog", () => {
  const reg = new ProviderRegistry();
  const provider = fakeProvider("demo", "/demo");
  const slots = provider.config.presentation.meals;
  slots.push(slots[0]);
  expect(() => reg.register(provider)).toThrow("meal slots");
  slots.length = 0;
  expect(() => reg.register(provider)).toThrow("meal slots");
});

test("a malformed schedule cannot register a timer", () => {
  const reg = new ProviderRegistry();
  const provider = fakeProvider("demo", "/demo");
  provider.config.schedule.push({ day: 1, hour: 24, minute: 0, refreshType: "all" });
  expect(() => reg.register(provider)).toThrow("schedule");
  expect(reg.getProviders()).toHaveLength(0);
});
