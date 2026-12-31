import { afterEach, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { MealNotFoundError } from "@/core/errors";
import type { PublicDayMenu, SitePresentation } from "@/core/types";
import { createApp, type McpFetchHandler } from "@/http/app";
import { createBapMcpHandler } from "@/mcp/handler";
import { MCP_TOOLS, type McpMealSource } from "@/mcp/server";
import { initializeRegistry } from "@/providers/init";

function presentation(id: string, name: string, schoolName: string, foodSearch: boolean): SitePresentation {
  return {
    id,
    name,
    schoolName,
    basePath: `/${id}`,
    description: name,
    keywords: [name],
    features: { foodSearch },
    meals: [{ id: "lunch", title: "점심", operatingHours: null, icon: "", background: "", activeUntilHour: 14 }],
  };
}

const lunchMenu: PublicDayMenu = {
  meals: [
    {
      id: "lunch",
      title: "점심",
      operatingHours: null,
      kcal: 800,
      image: null,
      groups: [{ id: "regular", label: null, price: null, items: ["흰쌀밥", "김치찌개"] }],
    },
  ],
};

const sources: McpMealSource[] = [
  {
    config: { presentation: presentation("kdmhs", "디미고 급식", "한국디지털미디어고등학교", true) },
    async getMealData(date) {
      if (date === "2026-08-25") {
        return lunchMenu;
      }
      throw new MealNotFoundError();
    },
    async searchFood(food) {
      if (food === "김치전") {
        return {
          foodName: food,
          matchedMenu: "김치전",
          image: "https://img.example/kimchi",
          date: "2026-08-20",
          mealType: "lunch",
          section: "regular",
        };
      }
      return null;
    },
  },
  {
    config: {
      presentation: {
        ...presentation("dgu", "D-Flex", "동국대학교", false),
        campus: "동국대학교 서울캠퍼스",
        webPath: "/dgu/dflex",
        seoTitle: "동국대 경영관 D-Flex 학식",
      },
    },
    async getMealData() {
      return { meals: [] };
    },
  },
  {
    config: { presentation: presentation("dgu-student", "학생식당", "동국대학교", false) },
    async getMealData() {
      return lunchMenu;
    },
  },
];

const handler = createBapMcpHandler({ sources, today: () => "2026-08-25" });

async function connectClient(endpoint: McpFetchHandler = handler) {
  const transport = new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    fetch: async (url, init) => endpoint.fetch(new Request(url, init)),
  });
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  await client.connect(transport);
  return client;
}

function textOf(result: { content: { type: string; text?: string }[] }): string {
  const block = result.content.find((item) => item.type === "text");
  return block && "text" in block ? (block.text ?? "") : "";
}

describe("밥.net MCP", () => {
  const clients: Awaited<ReturnType<typeof connectClient>>[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
  });

  async function client() {
    const connected = await connectClient();
    clients.push(connected);
    return connected;
  }

  test("lists meal tools", async () => {
    const mcp = await client();
    const listed = await mcp.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
      MCP_TOOLS.getMeals,
      MCP_TOOLS.listProviders,
      MCP_TOOLS.searchFood,
    ]);
    expect(listed.tools.find((tool) => tool.name === MCP_TOOLS.getMeals)?.description).toContain(
      "When to use this vs other tools",
    );
    expect(listed.tools.find((tool) => tool.name === MCP_TOOLS.searchFood)?.description).toContain(
      "When to use this vs other tools",
    );
  });

  test("HTTP and MCP routes for all registered providers share catalog order and public fields", async () => {
    const registry = initializeRegistry();
    const mcpHandler = createBapMcpHandler({ sources: registry.getProviders() });
    const app = createApp({ registry, mcpHandler });
    const mcp = await connectClient(app);
    try {
      const { providers }: { providers: SitePresentation[] } = await (
        await app.handle(new Request("http://test.local/"))
      ).json();
      const result = await mcp.callTool({ name: MCP_TOOLS.listProviders, arguments: {} });
      expect(JSON.parse(textOf(result)).providers).toEqual(
        providers.map(({ keywords, googleSiteVerification, meals, ...site }) => ({
          ...site,
          meals: meals.map(({ icon, background, ...slot }) => slot),
        })),
      );
    } finally {
      await mcp.close();
      await mcpHandler.close();
    }
  });

  test("list_providers returns catalog entries", async () => {
    const mcp = await client();
    const result = await mcp.callTool({ name: MCP_TOOLS.listProviders, arguments: {} });
    const body = JSON.parse(textOf(result));
    expect(body.providers.map((provider: { id: string }) => provider.id)).toEqual(["kdmhs", "dgu", "dgu-student"]);
    expect(body.providers[0].features.foodSearch).toBe(true);
    expect(body.providers[0]).toMatchObject({
      campus: "한국디지털미디어고등학교",
      webPath: "/kdmhs",
      seoTitle: "디미고 급식",
    });
    expect(body.providers[1]).toMatchObject({
      campus: "동국대학교 서울캠퍼스",
      basePath: "/dgu",
      webPath: "/dgu/dflex",
      seoTitle: "동국대 경영관 D-Flex 학식",
    });
  });

  test("get_meals resolves a Korean name and defaults to today", async () => {
    const mcp = await client();
    const result = await mcp.callTool({ name: MCP_TOOLS.getMeals, arguments: { provider: "디미고" } });
    const body = JSON.parse(textOf(result));
    expect(body.date).toBe("2026-08-25");
    expect(body.meals[0].groups[0].items).toContain("흰쌀밥");
  });

  test("get_meals distinguishes canteens at the same school", async () => {
    const mcp = await client();
    const getMeals = (provider: string) => mcp.callTool({ name: MCP_TOOLS.getMeals, arguments: { provider } });
    const ambiguous = await getMeals("동국대");
    expect(ambiguous.isError).toBe(true);
    expect(textOf(ambiguous)).toContain("dgu, dgu-student");
    expect(JSON.parse(textOf(await getMeals("dgu"))).provider.name).toBe("D-Flex");
    expect(JSON.parse(textOf(await getMeals("서울캠퍼스"))).provider.id).toBe("dgu");
    expect(JSON.parse(textOf(await getMeals("학생식당"))).provider.id).toBe("dgu-student");
  });

  test("get_meals surfaces domain 404s", async () => {
    const mcp = await client();
    const result = await mcp.callTool({
      name: MCP_TOOLS.getMeals,
      arguments: { provider: "kdmhs", date: "2020-01-01" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("식단 정보가 없어요");
  });

  test("search_food finds a past menu photo", async () => {
    const mcp = await client();
    const result = await mcp.callTool({ name: MCP_TOOLS.searchFood, arguments: { food: "김치전" } });
    const body = JSON.parse(textOf(result));
    expect(body.image).toBe("https://img.example/kimchi");
  });

  test("search_food rejects providers without foodSearch", async () => {
    const mcp = await client();
    const result = await mcp.callTool({ name: MCP_TOOLS.searchFood, arguments: { food: "김치전", provider: "dgu" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("지원하지 않");
  });

  test("resources and tools return the same public catalog and menu", async () => {
    const mcp = await client();
    const catalog = await mcp.readResource({ uri: "bap://providers" });
    const list = await mcp.callTool({ name: MCP_TOOLS.listProviders, arguments: {} });
    expect(catalog.contents[0]).toMatchObject({ mimeType: "application/json", text: textOf(list) });

    const day = await mcp.readResource({ uri: "bap://meals/kdmhs/2026-08-25" });
    const menu = await mcp.callTool({ name: MCP_TOOLS.getMeals, arguments: { provider: "kdmhs" } });
    expect(day.contents[0]).toMatchObject({ mimeType: "application/json", text: textOf(menu) });
    const missing = await mcp.readResource({ uri: "bap://meals/kdmhs/2026-08-24" });
    expect(missing.contents[0]).toMatchObject({ mimeType: "text/plain", text: "식단 정보가 없어요" });
  });

  test("search reports a missing menu separately from an unsupported provider", async () => {
    const mcp = await client();
    const result = await mcp.callTool({ name: MCP_TOOLS.searchFood, arguments: { food: "없는 메뉴" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("해당 메뉴를 찾을 수 없어요");
  });
});
