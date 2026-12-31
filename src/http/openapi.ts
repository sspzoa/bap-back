import { CONFIG } from "@/core/config";
import { MEAL_ERROR_MESSAGES } from "@/core/mealErrors";
import { APP_VERSION } from "@/core/version";
import type { ProviderRegistry } from "@/providers/registry";

export function openapiInfo(registry: ProviderRegistry) {
  const ids = registry.getProviders().map((provider) => provider.config.id);
  const providerList = ids.length > 0 ? ids.join(", ") : "등록된 프로바이더 없음";

  return {
    title: "밥.net API",
    version: APP_VERSION,
    description: [
      "학교와 구내식당의 식단을 조회할 수 있습니다.",
      "",
      "어떤 프로바이더든 응답은 동일한 `PublicDayMenu` 스키마로 내려옵니다. 한 번 연동하면 새 학교가 추가돼도 코드를 고칠 필요가 없어요.",
      "",
      "### 시작하기",
      "",
      "1. `GET /` — 사용 가능한 프로바이더 목록을 확인합니다.",
      "2. `GET /{provider}/{date}` — 원하는 날짜의 식단을 가져옵니다.",
      "",
      "### 알아두기",
      "",
      "- **날짜 형식** — `YYYY-MM-DD` (KST 기준)",
      "- **공통 응답 필드** — 식단 API의 JSON 응답에 `requestId`, `timestamp`가 포함됩니다",
      `- **프로바이더** — ${providerList}`,
      "- **인증** — 필요 없습니다. 바로 호출하세요",
      "",
      "### AI 에이전트 연동",
      "",
      "MCP를 지원합니다. `POST /mcp` (Streamable HTTP) 하나면 Cursor·Claude 같은 에이전트가 식단을 읽을 수 있어요.",
      "",
      "새 학교를 추가하고 싶다면 [bap-back README](https://github.com/sspzoa/bap-back#새-프로바이더-추가)를 참고하세요.",
    ].join("\n"),
  };
}

export function openapiServers() {
  const servers = [{ url: CONFIG.PUBLIC_API_URL, description: "프로덕션" }];
  if (process.env.NODE_ENV !== "production") {
    servers.push({
      url: `http://${CONFIG.SERVER.HOST}:${CONFIG.SERVER.PORT}`,
      description: "로컬",
    });
  }
  return servers;
}

export const openapiTags = [
  { name: "Catalog", description: "등록된 사이트와 화면 구성에 필요한 메타데이터" },
  { name: "Changelog", description: "semver별 사용자-facing 변경 이력" },
  { name: "Meals", description: "날짜별 식단 조회" },
  { name: "Search", description: "메뉴 이름으로 과거 급식 사진 찾기 (`foodSearch` 지원 프로바이더 전용)" },
  { name: "Health", description: "프로바이더별 데이터 적재 상태" },
  { name: "MCP", description: "AI 에이전트용 Model Context Protocol 엔드포인트" },
  { name: "Ads", description: "제휴 배너 노출·클릭 일별 카운터" },
];

export function routeDetails(registry: ProviderRegistry) {
  return {
    getCatalog: {
      tags: ["Catalog"],
      summary: "프로바이더 카탈로그 조회",
      description:
        "등록된 식당의 이름, 끼니, 아이콘과 지원 기능을 반환합니다. 식단 API 호출에는 `basePath`를 사용합니다. 밥.net 식당 페이지는 `webPath`를 사용하며, 생략 시 `basePath`를 사용합니다. `seoTitle`은 식당별 페이지 제목입니다.",
      operationId: "getCatalog",
    },
    getChangelog: {
      tags: ["Changelog"],
      summary: "CHANGELOG",
      description:
        "루트 `CHANGELOG.md`를 HTML 페이지로 렌더링합니다. 프론트 홈 **CHANGELOG** 링크가 이 URL로 이동합니다.",
      operationId: "getChangelog",
    },
    recordPartnerAdEvent: {
      tags: ["Ads"],
      summary: "제휴 배너 노출·클릭 기록",
      description: [
        "급식 화면의 제휴 배너가 뷰포트에 보이거나 클릭되면 브라우저가 이 주소로 보냅니다. 같은 동작의 중립 경로는 `POST /c/hit`입니다.",
        "본문은 `{ siteId, slot, type }` 이고 `type` 은 `impression` 또는 `click` 입니다.",
        "슬롯은 `mobile-<끼니 id>`(디미고는 `mobile-breakfast`, `mobile-lunch`, `mobile-dinner`) 또는 데스크톱 `pc` 입니다.",
        "날짜는 서버의 서울 달력으로 붙고, `bap.partner_ad_daily` 일별 카운터만 올립니다. IP와 User-Agent는 저장하지 않습니다.",
      ].join("\n"),
      operationId: "recordPartnerAdEvent",
    },
    getHealth: {
      tags: ["Health"],
      summary: "프로바이더 상태 확인",
      description:
        "프로바이더에 저장된 식단 문서 수와 마지막 갱신 시각을 반환합니다. 데이터가 최신인지 모니터링할 때 사용하세요. 참고로 `database.connected`는 실시간 ping이 아니라 항상 `true`입니다.",
      operationId: "getHealth",
    },
    searchFood: {
      tags: ["Search"],
      summary: "메뉴 사진 검색",
      description: [
        "메뉴 이름으로 가장 최근에 나온 급식 사진을 찾아줍니다. 가장 최근 기록에 사진이 없으면 `image`는 빈 문자열입니다.",
        "",
        `현재 지원 프로바이더: ${
          registry
            .getProviders()
            .filter((provider) => provider.config.presentation.features.foodSearch)
            .map((provider) => `\`${provider.config.id}\``)
            .join(", ") || "없음"
        }`,
      ].join("\n"),
      operationId: "searchFood",
    },
    getMeals: {
      tags: ["Meals"],
      summary: "날짜별 식단 조회",
      description: [
        "지정한 날짜의 식단을 반환합니다. 끼니 순서는 카탈로그의 `meals` 배열과 동일합니다.",
        "",
        "프로바이더마다 그룹 구성이 조금 다릅니다.",
        "",
        "- **급식형** — `regular` / `plus` / `simple` 그룹, 칼로리(`kcal`)와 급식 사진(`image`) 포함",
        "- **코너형** — 코너별 그룹. 공통 가격은 `price`, 메뉴별 가격은 `items`의 음식 이름 옆에 표시",
        "",
        `식단이 없으면 조회 범위 밖은 "${MEAL_ERROR_MESSAGES.noMealData}", 범위 안 빈 날짜(방학·휴무 등)는 "${MEAL_ERROR_MESSAGES.noMealOperation}".`,
      ].join("\n"),
      operationId: "getMeals",
    },
    mcp: {
      tags: ["MCP"],
      summary: "MCP 엔드포인트 (Streamable HTTP)",
      description: [
        "Cursor·Claude 같은 에이전트가 식단을 바로 읽게 하는 MCP 엔드포인트입니다. 인증 없이 Streamable HTTP로 연결됩니다. 사용자가 오늘 점심, 특정 학교 메뉴, 급식 사진을 묻거나 식단을 근거로 답해야 하면 — 학교 이름을 말하지 않아도 — 이 서버를 쓰면 됩니다.",
        "",
        "**언제 어떤 도구**",
        "- `bap_list_providers` — 식당 id·끼니 슬롯·사진검색 지원 여부를 확정. 세션에서 한 번이면 충분합니다",
        "- `bap_get_meals` — 하루(또는 한 끼) 식단. 식단 질의의 기본 도구",
        "- `bap_search_food` — 메뉴 이름으로 과거 급식 사진. 오늘 메뉴 목록이 아닙니다",
        "",
        "**잘 쓰는 법**",
        "- 시간대는 항상 KST. `오늘`/`내일`은 호출 전에 `YYYY-MM-DD`로 바꿉니다",
        "- `provider`는 카탈로그에 나온 id 또는 식당 이름을 받습니다. 애매하면 목록을 보고 id로 다시 호출하세요",
        "- 한 식당·하루에 한 호출. 여러 날은 날짜마다 따로",
        "",
        "**리소스** — `bap://providers`, `bap://meals/{provider}/{date}`",
        "",
        "**연결 설정**",
        "",
        "```json",
        `{ "mcpServers": { "밥.net": { "url": "${CONFIG.PUBLIC_API_URL}/mcp" } } }`,
        "```",
      ].join("\n"),
      operationId: "mcp",
    },
  };
}
