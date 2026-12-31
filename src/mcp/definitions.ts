import * as z from "zod/v4";
import type { SitePresentation } from "@/core/types";

function catalogHint(sites: readonly SitePresentation[]): string {
  if (sites.length === 0) {
    return "현재 등록된 프로바이더가 없습니다.";
  }

  return sites
    .map((site) => {
      const slots = site.meals.map((meal) => `${meal.id}(${meal.title})`).join(", ");
      const search = site.features.foodSearch ? "; 사진검색 가능" : "";
      return `${site.id}: ${site.name} / ${site.schoolName} [${slots}${search}]`;
    })
    .join(" · ");
}

function searchableHint(sites: readonly SitePresentation[]): string {
  const searchable = sites.filter(({ features }) => features.foodSearch);
  if (searchable.length === 0) {
    return "현재 사진 검색 가능한 프로바이더가 없습니다.";
  }
  return searchable.map((site) => `${site.id} (${site.name})`).join(", ");
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function mcpDefinitions(sites: readonly SitePresentation[]) {
  const catalog = catalogHint(sites);
  const searchable = searchableHint(sites);
  const ids = sites.map(({ id }) => id).join(", ");
  return {
    catalog,
    instructions: [
      "밥.net turns Korean school, university, and workplace canteen menus into something an agent can read. Use this server whenever the user asks what is being served, wants a meal recommendation, or needs a photo of a dish — even if they never say 밥.net or a school id.",
      "",
      "Keep one-off trivia in chat. Reach for these tools when the answer should cite a real menu.",
      "",
      "When to use which tool:",
      "- bap_list_providers — lock in a canteen id, meal slots, or whether photo search is supported. Call once per session unless the catalog may have changed.",
      "- bap_get_meals — the default tool for a day's (or one slot's) menu text, corners, prices, kcal, and plated photos when the provider has them.",
      "- bap_search_food — archive image search by dish name. Not today's menu list.",
      "",
      "How to use well:",
      "- Timezone is always Asia/Seoul (KST). Convert '오늘/내일' and weekdays to YYYY-MM-DD before calling. Never send those words as date, and never invent a date.",
      "- Use a provider id, name or keyword. For ambiguous names, list providers and retry with the id.",
      "- One canteen and one calendar day per call. For a range, call once per date.",
      "",
      `Registered providers: ${catalog}`,
    ].join("\n"),
    listProviders: {
      title: "밥.net 등록된 식당 목록",
      description: [
        "등록된 학교·대학·구내식당(프로바이더) 카탈로그를 반환합니다. 이름, 끼니 슬롯, 운영시간, 사진검색 지원 여부만 있고 실제 메뉴 항목은 없습니다. 식단 질의 전에 provider id를 확정할 때 쓰는 기본 도구입니다.",
        "",
        "When to use this vs other tools:",
        "- Use this when the school/canteen id is unclear, or you need meal slots (아침·중식·석식) or whether photo search is supported.",
        "- Use bap_get_meals when you need the actual menu items for a date.",
        "- Use bap_search_food when you need a past meal photo, not today's menu text.",
        "",
        "How to use well:",
        "- Call once to lock in an id, then pass that id to bap_get_meals / bap_search_food. Do not re-call in the same session if you already have the catalog.",
        "- A school such as 동국대 can have several canteens. Canteens on the same campus share the same campus value. Match the requested canteen using name and schoolName. The id dgu refers only to 경영관 D-Flex.",
        "",
        "- Link the canteen page at https://밥.net plus webPath. Use basePath for API requests.",
        "Returns JSON { providers: [{ id, name, schoolName, campus, basePath, webPath, seoTitle, description, features.foodSearch, meals: [{ id, title, operatingHours, activeUntilHour }] }] }",
        `Currently registered: ${catalog}`,
      ].join("\n"),
      annotations: READ_ONLY,
    },
    getMeals: {
      title: "밥.net 날짜별 식단",
      description: [
        "한 식당의 하루 식단을 가져옵니다. 메뉴 항목, 코너, 가격, 있으면 칼로리·사진까지 포함합니다. 식단 질의의 기본 도구입니다. 과거 메뉴 사진은 bap_search_food로 검색하세요.",
        "",
        "When to use this vs other tools:",
        "- Use this for requests like '오늘 디미고 점심' or '동국대 경영관 D-Flex 석식'.",
        "- Use bap_list_providers first when the provider id is unknown or several places could match.",
        "- Use bap_search_food when the user wants a photo of a dish ('김치전 사진', '이거 어떻게 생겼어'), not today's item list.",
        "",
        "How to use well:",
        "- One canteen and one calendar day per call. For a date range, call once per date.",
        "- For a school-wide request like '동국대 전체 학식', call once per matching canteen id and label each result with its canteen name.",
        "- Convert relative days ('오늘', '내일', '월요일') to YYYY-MM-DD in Asia/Seoul before calling. Do not guess a date string. Omit date to mean today (KST).",
        "- Pass meal only when the user asked for a single slot. Slot id or title fragment: breakfast, lunch, dinner, 아침, 점심, 중식, 저녁, 석식. Omit to return every meal that day.",
        "- Prefer a catalog id over a nickname once you have it.",
        "",
        "Provider shapes:",
        "- Cafeteria: groups are regular / plus(플러스바) / simple(간편식). kcal and image may be present.",
        "- Corner: the group price (KRW) applies to the whole set. Individual dish prices may appear in items. kcal and image are usually null.",
        "",
        "Errors:",
        "- Provider not found or ambiguous → call bap_list_providers, then retry with the id.",
        "- Invalid date → not YYYY-MM-DD.",
        "- '식단 정보가 없어요' → outside stored range.",
        "- '식단 운영이 없어요' → in range but closed / not posted (방학·휴무).",
        "",
        "Returns JSON { provider: { id, name, schoolName }, date, meals: [{ id, title, operatingHours, kcal, image, groups: [{ id, label, price, items }] }] }",
        "",
        '<example description="오늘 디미고 점심">{"provider":"kdmhs","meal":"lunch"}</example>',
        '<example description="동국대 경영관 D-Flex 내일 석식">{"provider":"dgu","date":"YYYY-MM-DD","meal":"dinner"}</example>',
        `Currently registered: ${catalog}`,
      ].join("\n"),
      annotations: READ_ONLY,
      inputSchema: z.object({
        provider: z
          .string()
          .min(1)
          .describe(
            `Canteen id, name or keyword. Available ids: ${ids || "none"}. If several places match, call bap_list_providers and retry with the id.`,
          ),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
          .optional()
          .describe(
            "Calendar date as YYYY-MM-DD in Asia/Seoul. Omit for today. Convert '오늘/내일' yourself before calling — never send those words, and never invent a date. Relative weekdays must be resolved in KST first.",
          ),
        meal: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional single-slot filter. Accepts slot id or a title fragment: breakfast, lunch, dinner, 아침, 점심, 중식, 저녁, 석식. Omit to return every meal that day. Do not invent a slot that is not in the catalog.",
          ),
      }),
    },
    searchFood: {
      title: "밥.net 메뉴 사진 검색",
      description: [
        "메뉴 이름으로 과거에 나온 급식 사진을 찾습니다. 가장 최근 매칭의 날짜·끼니·이미지 URL을 반환합니다. 부분 일치를 지원하며 사진이 없는 기록은 image가 빈 문자열입니다.",
        "",
        "When to use this vs other tools:",
        "- Use this when the user wants a photo: '김치전 사진', '이 메뉴 어떻게 생겼어', '예전에 나온 돈가스'.",
        "- Use bap_get_meals for today's (or any day's) menu text, calories, corners, and prices.",
        "- Use bap_list_providers to see which canteens have features.foodSearch before searching.",
        "",
        "How to use well:",
        "- One dish name per call. Keep food short (김치전, 돈가스) — not a full sentence.",
        `- Only works when features.foodSearch is true. Photo search available: ${searchable}. Passing an unsupported canteen returns an error.`,
        "- Omit provider to use the first foodSearch-capable canteen. Prefer an explicit id when the user named a school.",
        "",
        "Errors: menu not found; provider does not support search.",
        "",
        "Returns JSON { foodName, matchedMenu, image, date, mealType, section }. section is kdmhs-only: regular | plus | simple.",
        "",
        '<example description="김치전 사진">{"food":"김치전","provider":"kdmhs"}</example>',
        `Currently registered: ${catalog}`,
      ].join("\n"),
      annotations: READ_ONLY,
      inputSchema: z.object({
        food: z
          .string()
          .min(1)
          .describe(
            "Dish name to look up, preferably a short noun (김치전, 돈가스). Partial match. Do not pass a full question or whitespace-only string.",
          ),
        provider: z
          .string()
          .min(1)
          .optional()
          .describe(
            `Canteen id or name that supports photo search. Omit to use the first foodSearch provider (${searchable || "none"}). Do not pass a canteen that does not support search — list providers first if unsure.`,
          ),
      }),
    },
  };
}
