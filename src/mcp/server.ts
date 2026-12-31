import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { ApiError } from "@/core/errors";
import type { SitePresentation } from "@/core/types";
import { APP_VERSION } from "@/core/version";
import { mcpDefinitions } from "@/mcp/definitions";
import { createProviderResolver, resolveMeals } from "@/mcp/resolve";
import type { MealProvider } from "@/providers/types";
import { isValidDate, seoulDate } from "@/utils/date";

export const MCP_SERVER_NAME = "밥.net";
export const MCP_SERVER_VERSION = APP_VERSION;

export const MCP_TOOLS = {
  listProviders: "bap_list_providers",
  getMeals: "bap_get_meals",
  searchFood: "bap_search_food",
} as const;

export interface McpMealSource extends Pick<MealProvider, "getMealData" | "searchFood"> {
  id: string;
  presentation: SitePresentation;
}

export interface BapMcpOptions {
  sources: McpMealSource[];
  today?: () => string;
}

function jsonResult(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function errorResult(message: string) {
  return { isError: true as const, content: [{ type: "text" as const, text: message }] };
}

function catalogEntry(source: McpMealSource) {
  const { presentation } = source;
  return {
    id: source.id,
    name: presentation.name,
    schoolName: presentation.schoolName,
    basePath: presentation.basePath,
    webPath: presentation.webPath ?? presentation.basePath,
    seoTitle: presentation.seoTitle ?? presentation.name,
    description: presentation.description,
    features: presentation.features,
    meals: presentation.meals.map((meal) => ({
      id: meal.id,
      title: meal.title,
      operatingHours: meal.operatingHours,
      activeUntilHour: meal.activeUntilHour,
    })),
  };
}

function asResolvable(source: McpMealSource) {
  return {
    id: source.id,
    name: source.presentation.name,
    schoolName: source.presentation.schoolName,
    basePath: source.presentation.basePath,
    keywords: source.presentation.keywords,
    source,
  };
}

async function readMeals(source: McpMealSource, date: string, meal?: string) {
  if (!isValidDate(date)) {
    return errorResult("날짜는 YYYY-MM-DD 형식이어야 해요.");
  }

  try {
    const menu = await source.getMealData(date);
    const meals = resolveMeals(menu.meals, meal);
    if (!meals.ok) {
      return errorResult(meals.message);
    }

    return jsonResult({
      provider: {
        id: source.id,
        name: source.presentation.name,
        schoolName: source.presentation.schoolName,
      },
      date,
      meals: meals.value,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return errorResult(error.message);
    }
    throw error;
  }
}

export function sourcesFromProviders(providers: readonly MealProvider[]): McpMealSource[] {
  return providers.map((provider) => ({
    id: provider.config.id,
    presentation: provider.config.presentation,
    getMealData: (date) => provider.getMealData(date),
    searchFood: provider.searchFood?.bind(provider),
  }));
}

export function createBapMcpServer(options: BapMcpOptions): McpServer {
  const { sources } = options;
  const today = options.today ?? seoulDate;
  const definitions = mcpDefinitions(sources);
  const resolvable = sources.map(asResolvable);
  const resolveProvider = createProviderResolver(resolvable);
  const providers = { providers: sources.map(catalogEntry) };
  const defaultSearch = resolvable.find(({ source }) => source.searchFood);

  const server = new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      title: "밥.net 식단",
      websiteUrl: "https://밥.net",
    },
    {
      instructions: definitions.instructions,
    },
  );

  server.registerTool(MCP_TOOLS.listProviders, definitions.listProviders, async () => jsonResult(providers));

  server.registerTool(MCP_TOOLS.getMeals, definitions.getMeals, async ({ provider, date, meal }) => {
    const resolved = resolveProvider(provider);
    if (!resolved.ok) {
      return errorResult(resolved.message);
    }
    return readMeals(resolved.value.source, date ?? today(), meal);
  });

  server.registerTool(MCP_TOOLS.searchFood, definitions.searchFood, async ({ food, provider }) => {
    const query = food.trim();
    if (!query) {
      return errorResult("food(메뉴 이름)를 입력해 주세요.");
    }

    if (!defaultSearch) {
      return errorResult("메뉴 검색을 지원하는 프로바이더가 없어요.");
    }

    const target = provider ? resolveProvider(provider) : { ok: true as const, value: defaultSearch };

    if (!target.ok) {
      return errorResult(target.message);
    }

    const source = target.value.source;
    if (!source.searchFood) {
      return errorResult(`${source.id}는 메뉴 검색을 지원하지 않아요.`);
    }

    const result = await source.searchFood(query);
    if (!result) {
      return errorResult(`해당 메뉴를 찾을 수 없어요: ${query}`);
    }

    return jsonResult(result);
  });

  server.registerResource(
    "providers",
    "bap://providers",
    {
      title: "등록된 식당 목록",
      description: `Same catalog JSON as bap_list_providers — canteen metadata and meal slots, not daily menus. Read this to lock in an id before fetching meals. Currently: ${definitions.catalog}`,
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(providers, null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "meals",
    new ResourceTemplate("bap://meals/{provider}/{date}", {
      list: async () => ({
        resources: sources.map((source) => ({
          uri: `bap://meals/${source.id}/${today()}`,
          name: `${source.presentation.name} 오늘`,
          mimeType: "application/json",
        })),
      }),
    }),
    {
      title: "날짜별 식단",
      description:
        "Same daily menu JSON as bap_get_meals. URI is bap://meals/{provider}/{date}. date must be YYYY-MM-DD (KST). provider is an id or name. Convert '오늘/내일' before building the URI — do not put those words in the path.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const providerQuery = String(variables.provider ?? "");
      const date = String(variables.date ?? today());
      const resolved = resolveProvider(providerQuery);
      if (!resolved.ok) {
        return {
          contents: [{ uri: uri.href, mimeType: "text/plain", text: resolved.message }],
        };
      }

      const result = await readMeals(resolved.value.source, date);
      const text = result.content[0]?.text ?? "";
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "isError" in result ? "text/plain" : "application/json",
            text,
          },
        ],
      };
    },
  );

  return server;
}
