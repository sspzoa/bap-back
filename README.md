# bap-back

[밥.net](https://밥.net) 식단 API. 학교·대학·구내식당마다 **프로바이더** 하나씩 등록하고, 공개 응답은 하나의 스키마로 통일합니다.

문서: [api.밥.net/docs](https://api.밥.net/docs) · 프론트: [bap-web](https://github.com/sspzoa/bap-web) · 에이전트: [AGENTS.md](./AGENTS.md)

## 아키텍처

```
HTTP (Elysia, src/http/app.ts)
  ├─ GET  /            카탈로그 (presentation[])
  ├─ GET  /docs        Scalar (`@elysiajs/openapi`, 스펙: /docs/openapi.json)
  ├─ POST /mcp         MCP Streamable HTTP (같은 프로바이더 레이어)
  └─ ProviderRegistry ── kdmhs | dgu | dgu-sangnok-{1,2,3}f | dgu-namsan
         ├─ scrape / parse / OCR  →  MongoDB (프로바이더별 DB)
         └─ publicMenu.ts        →  PublicDayMenu (공개 API · MCP)
```

- **Mongo 저장 형식**은 프로바이더마다 다릅니다 (급식 `breakfast/lunch/dinner` vs 코너 `meals[]`).
- **식단 조회**는 HTTP의 `data.meals`와 MCP의 `meals`에 같은 공개 스키마를 사용합니다.
- **카탈로그**는 [catalogSite](src/core/catalog.ts)가 각 프로바이더의 `config.presentation`에 기본값을 채워 만듭니다. `GET /`와 OpenAPI는 이 목록을 사용하고, MCP `bap_list_providers`는 검색 키워드와 웹 전용 속성(검증 코드, 아이콘, 배경)을 제외한 정보를 제공합니다.

## 빠른 시작

```bash
bun install --frozen-lockfile
MONGODB_URI=mongodb://127.0.0.1:27017 bun start   # 기본 :3000
```

| 프로바이더 | 로컬에서 식단 적재 | 비고 |
|---|---|---|
| kdmhs | ✅ HTML 스크래핑 | 규칙 기반 파서. AI 분류 없음 |
| 상록원 1·2·3층 | ✅ HTML 스크래핑 | 동국대 생협의 주간표와 당일 휴무 안내 |
| D-Flex, 남산학사 | ❌ OCR 필요 | 새 이미지를 인식하려면 `MINDLOGIC_KEY` 필요 |

```bash
bun run check  # Biome → TypeScript → bun test
bun run format # 자동 수정은 별도 명령
```

## 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `3000` | HTTP 포트 |
| `MONGODB_URI` | `mongodb://localhost:27017` | Mongo 연결 문자열. 원격 연결은 TLS 인증서와 호스트 이름을 검증합니다. 사설 CA를 사용하면 드라이버에 해당 CA를 지정하세요. |
| `MINDLOGIC_KEY` | `""` | 경영관 D-Flex와 남산학사 주간표 OCR (Mindlogic 게이트웨이, `gpt-6-luna`) |
| `PUBLIC_API_URL` | `https://api.밥.net` | Scalar와 MCP 안내에서 사용하는 공개 API 호스트 |
| `LOG_LEVEL` | `INFO` | 로그 레벨 |
| `NODE_ENV` | — | `production`이면 CORS에서 localhost 제외 |

Docker 이미지는 `TZ=Asia/Seoul`. 식단은 **스케줄러**가 프로바이더별 `schedule`에 따라 자동 수집합니다. 수동 refresh HTTP API는 없습니다.

## API

### `GET /`

등록된 식당을 `providers` 배열에 담아 반환합니다. `campus`가 같은 식당은 한 캠퍼스로 묶습니다. 프로바이더 설정에서 `campus`, `webPath`, `seoTitle`을 생략하면 각각 `schoolName`, `basePath`, `name`으로 채웁니다.

식당 페이지를 공유할 때는 `https://밥.net`에 `webPath`를 붙입니다. `webPath`가 없으면 `basePath`를 사용합니다. 날짜별 식단 API는 계속 `basePath`를 사용합니다. 예를 들어 [경영관 D-Flex 식당 페이지](https://밥.net/dgu/dflex)의 2026년 12월 31일 식단은 [`GET /dgu/2026-12-31`](https://api.밥.net/dgu/2026-12-31)로 조회합니다.

```json
{
  "requestId": "...",
  "timestamp": "...",
  "message": "api.밥.net",
  "providers": [
    {
      "id": "kdmhs",
      "name": "디미고 급식",
      "schoolName": "한국디지털미디어고등학교",
      "campus": "한국디지털미디어고등학교",
      "basePath": "/kdmhs",
      "webPath": "/kdmhs",
      "seoTitle": "디미고 급식표",
      "description": "...",
      "keywords": ["..."],
      "features": { "foodSearch": true },
      "meals": [
        {
          "id": "breakfast",
          "title": "아침",
          "operatingHours": null,
          "icon": "/icon/breakfast.svg",
          "background": "/img/breakfast.svg",
          "activeUntilHour": 8
        }
      ]
    }
  ]
}
```

### `GET /docs`

Scalar. OpenAPI 스펙은 `GET /docs/openapi.json`. 등록된 프로바이더 id와 검색을 지원하는 기관 목록은 레지스트리에서 가져옵니다.

### `GET /{provider}/{YYYY-MM-DD}`

```json
{
  "requestId": "...",
  "timestamp": "...",
  "date": "2026-08-25",
  "data": {
    "meals": [
      {
        "id": "lunch",
        "title": "중식",
        "operatingHours": "11:30~14:00",
        "kcal": null,
        "image": null,
        "groups": [
          { "id": "A코너", "label": "반식(A코너)", "price": "6500", "items": ["..."] }
        ]
      }
    ]
  }
}
```

- kdmhs: `groups` = regular / plus(플러스바) / simple(간편식), `kcal`·`image` 채워짐
- 동국대 식당은 코너별로 `groups`를 구성합니다. 코너 공통 가격은 `price`에, 메뉴별 가격은 각 `items`의 음식 이름 옆에 표시합니다.

### `GET /{provider}/health`

DB 문서 수·마지막 갱신 시각. `database.connected`는 현재 **항상 `true`** (실제 ping 아님 — 개선 예정).

### `GET /kdmhs/search/{food}`

서울 기준 오늘 이전의 식단을 최신순으로 검색합니다. 공백과 영문 대소문자를 무시하고 메뉴 이름의 일부도 일치시킵니다. 사진이 없는 최신 기록의 `image`는 빈 문자열입니다.

### `POST /c/hit`

제휴 배너 노출·클릭. `POST /partner-ads/events`와 같고, 브라우저가 쓰는 경로입니다. 본문 `{ "siteId", "slot", "type" }`.

### `POST /partner-ads/events`

제휴 배너 노출·클릭. 본문 `{ "siteId", "slot", "type" }`. `type` 은 `impression` 또는 `click`. 슬롯은 `mobile-<끼니 id>` 또는 `pc`. 서울 날짜 기준 `bap.partner_ad_daily` 카운터만 증가합니다. 프론트(`밥.net`) Origin 이 아닌 요청과 봇 User-Agent 는 저장하지 않습니다.

### `POST /mcp`

[MCP](https://modelcontextprotocol.io) Streamable HTTP. Cursor·Claude 등 에이전트가 같은 식단 데이터를 도구로 호출합니다. 인증 없음.

Cursor (`~/.cursor/mcp.json` 또는 프로젝트 `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "밥.net": {
      "url": "https://api.밥.net/mcp"
    }
  }
}
```

| 도구 | 인자 | 설명 |
|---|---|---|
| `bap_list_providers` | — | 캠퍼스·식당 id·끼니 슬롯·사진검색 지원 여부. 식단 질의 전에 id를 확정할 때 |
| `bap_get_meals` | `provider`, `date?`, `meal?` | 하루(또는 한 끼) 식단. `date` 생략 시 오늘(KST). `오늘`/`내일`은 호출 전에 `YYYY-MM-DD`로 |
| `bap_search_food` | `food`, `provider?` | 메뉴 이름으로 과거 급식 사진. 오늘 메뉴 목록이 아님 (`foodSearch` 프로바이더) |

리소스: `bap://providers`, `bap://meals/{provider}/{date}`.

### 오류

```json
{ "requestId": "...", "timestamp": "...", "error": "식단 정보가 없어요" }
```

| HTTP | 메시지 예 | 의미 |
|---|---|---|
| 404 | `식단 정보가 없어요` | 저장된 날짜 범위 밖 |
| 404 | `식단 운영이 없어요` | 범위 안이지만 데이터 없음 |
| 400 | `Invalid date format` | 날짜 형식 오류 |

루트 `/:date` 같은 레거시 경로는 **없습니다**.

## 프로바이더

| ID | API `basePath` | 웹 `webPath` | Mongo DB | 수집 | 끼니 |
|---|---|---|---|---|---|
| kdmhs | `/kdmhs` | `/kdmhs` | `bap` | HTML | 아침·점심·저녁 |
| dgu | `/dgu` | `/dgu/dflex` | `dgu-bap` | [경영관 D-Flex](https://www.dongguk.edu/article/FOODDFLEX/list) OCR | 중·석 |
| dgu-sangnok-1f | `/dgu-sangnok-1f` | `/dgu/sangnok/1f` | `dgu-sangnok-1f-bap` | 상록원 1층 솥앤누들 HTML | 중·석 |
| dgu-sangnok-2f | `/dgu-sangnok-2f` | `/dgu/sangnok/2f` | `dgu-sangnok-2f-bap` | 상록원 2층 학생식당 HTML | 중·석 |
| dgu-sangnok-3f | `/dgu-sangnok-3f` | `/dgu/sangnok/3f` | `dgu-sangnok-3f-bap` | 상록원 3층 교직원식당 HTML | 중·석 |
| dgu-namsan | `/dgu-namsan` | `/dgu/namsan` | `dgu-namsan-bap` | [남산학사 식당](https://dorm.dongguk.edu/article/food/list) OCR | 조·중·석 |

동국대는 서울캠퍼스의 다섯 식당을 제공합니다. MCP에서는 `동국대 상록원 2층`이나 `남산학사`처럼 식당을 구분해 조회할 수 있습니다.

상록원 세 층은 [생협 주간 식단](https://dgucoop.dongguk.edu:44649/store/store.php?w=4&l=2)을 함께 읽고 층별로 저장합니다. 매일 06:15에 이번 주를 확인하고, 서버 시작 시와 토요일에는 다음 주와 직전 네 주도 가져옵니다. 방학 등으로 특정 층이 주간표에서 빠지면 [오늘의 식단](https://dgucoop.dongguk.edu:44649/store/store.php?w=4)에서 당일 휴무를 확인합니다. 1층은 코너별 영업시간과 휴게시간에 따라 중식과 석식을 나눕니다. 분식은 생협 표에 올라오는 날에만 1층 코너로 제공합니다.

남산학사는 토요일 03:10에 이번 주와 다음 주, 직전 두 주의 누락분을 수집하고 평일 10:30에 이번 주를 다시 확인합니다. 조식은 천원의 아침밥이 게시된 날짜에만 표시합니다.

D-Flex는 게시글 제목에서 `[2026.12.07. ~ 2026.12.11.]`과 `[2026-12-14 ~ 2026-12-18]`을 모두 인식합니다. 서버 기동 시와 토요일 03:00에 이번 주와 다음 주를 수집하고, 직전 두 주는 저장되지 않은 날짜만 보충합니다. 휴무일로 저장된 빈 식단도 수집된 것으로 봅니다.

Mongo 문서 envelope (공통):

```json
{
  "_id": "2026-08-25",
  "data": { "...프로바이더별..." },
  "createdAt": "...",
  "updatedAt": "..."
}
```

### 수집과 저장

- **디미고**는 서울 시간 03시에 지난주·이번 주·다음 주를 수집합니다. 기존 일회성 재수집은 2026-10-25부터 시작하며 모든 주가 성공하면 `bap.kdmhs_jobs`에 완료를 기록합니다. 사진 갱신은 당일 열에서 사진과 열량만 읽습니다. 표에서 빠진 끼니나 사진으로 기존 메뉴를 지우지 않습니다.
- **D-Flex와 남산학사**는 첫 페이지로 필요한 기간을 채울 수 없을 때 두 번째 페이지까지 조회합니다. 수정 글을 우선하고, 요청한 날짜와 OCR 응답의 날짜 집합이 다르면 그 주를 저장하지 않습니다. 날짜에 명시된 빈 식단은 휴무로 취급합니다.
- OCR 결과는 기관별 `weekly_ocr_cache`에 저장합니다. 이미지 내용, 날짜와 순서, 모델, 지시문, 스키마가 같으면 검증을 다시 거쳐 재사용합니다. 이미지 원본은 저장하지 않으며 `createdAt`에 60일 TTL 인덱스를 둡니다. 동일 프로세스 내 중복 요청은 진행 중인 작업을 공유합니다.
- 한 주에 여러 날짜를 저장할 때는 `bulkWrite`를 한 번 호출합니다. 원자성은 날짜 단위입니다. 같은 식단은 `updatedAt`을 유지하고 누락분만 보충할 때는 `$setOnInsert`로 기존 문서를 보호합니다. 종료 시 서버는 수집·저장 작업이 끝나면 DB 연결을 닫습니다.

### 기존 디미고 식단의 검색 인덱스

신규 수집분에는 메뉴별 한 글자와 연속 두 글자를 중복 없이 `data.foodSearchV1`에 저장합니다. `{ "data.foodSearchV1": 1, _id: -1 }`로 후보 날짜를 좁힌 후 각 메뉴에서 전체 검색어를 확인합니다. 공개 응답에 키를 노출하지 않습니다. 검색 키가 없는 기존 식단도 조회할 수 있습니다.

기동 직후와 매일 전체 수집이 끝나면 검색 키가 없는 날짜를 확인하고 자동으로 채웁니다. 별도로 진행 상황을 확인하거나 다시 실행하려면 대상 `MONGODB_URI`를 확인하고 다음 명령을 사용합니다. `--apply`는 검색용 인덱스를 생성하고 키가 없는 문서만 100건씩 처리합니다. 식단과 시각은 유지되며, 실행 중 갱신된 문서는 건너뜁니다. 재실행할 수 있습니다.

```bash
bun run db:food-search          # 미처리 건수 확인
bun run db:food-search --apply  # 파생 키 추가
bun run db:food-search          # 잔여 건수 확인
```

## 새 프로바이더 추가

백엔드만 추가하면 됩니다. HTTP `/{id}/{date}`, `GET /` 카탈로그, `GET /docs` Scalar, MCP (`bap_list_providers` · `bap_get_meals`), 프론트 홈·manifest가 **같은 presentation**으로 따라옵니다. bap-web에 `src/sites/{id}/` 나 프로바이더 id 하드코딩을 넣지 마세요.

공개 문서: [api.밥.net/docs](https://api.밥.net/docs)

### 1. 디렉터리

영문, 숫자, `_`, `-`로 식별자를 정합니다. 경로의 첫 부분과 카탈로그 id를 같게 두고 MongoDB 이름은 `dbName`으로 지정합니다.

```
src/providers/{id}/
  config.ts      ProviderConfig + presentation
  service.ts     수집·저장, 날짜 조회
  index.ts       createXxxProvider()
  scrape.ts      선택 — HTML/게시판
  parse.ts       선택 — 파서 (테스트하기 쉬운 순수 함수)
  ocr.ts         선택 — dgu·dgu-namsan 패턴
```

참고 구현: 급식형 `src/providers/kdmhs/`, 코너·OCR형 `src/providers/dgu/`, 여러 식당이 한 표를 공유하는 HTML형 `src/providers/dgu-coop/`.

### 2. `config.ts`

| 필드 | 규칙 |
|---|---|
| `id` | `basePath`에서 `/`를 뺀 값과 동일 (`acme` ↔ `/acme`) |
| `dbName` | 프로바이더마다 별도 DB 권장 |
| `collection` | 보통 `meal_data` |
| `schedule` | `day`는 `Date#getDay()` (0=일 … 6=토). `today`는 해당 날짜, `all`은 주간·전체 재수집 |
| `presentation` | 웹·MCP가 공통으로 사용하는 공개 식당 정보입니다. |
| `presentation.campus` | 같은 값을 가진 식당을 홈과 식당 전환 목록에서 한 캠퍼스로 묶습니다. 생략하면 `schoolName`을 사용합니다. |
| `presentation.webPath` | 밥.net의 고유한 식당 페이지 경로입니다. 각 구간은 영문, 숫자, `-`, `_`로 구성하며 `/`로 시작합니다. 생략하면 `basePath`를 사용합니다. `/docs`, `/c`, `/_next` 등 예약 경로와 중복 경로는 등록할 수 없습니다. |
| `presentation.seoTitle` | 학교와 식당을 구분할 수 있는 페이지 제목입니다. 브랜드명은 제외하며, 미지정 시 `name`을 사용합니다. |
| `presentation.description` | 실제 제공하는 식사 시간대, 코너 등 해당 식당의 특징을 설명합니다. |

`presentation.meals` 슬롯은 빠짐없이 채웁니다. `icon`·`background`는 bap-web `public` 경로입니다. 기존 `/icon/lunch.svg`, `/img/lunch.svg`를 재사용하면 프론트 변경이 없습니다. `/img/{끼니}.svg`는 디미고 본관, `/img/dgu-{끼니}.svg`는 동국대 명진관 그림입니다. 새 그림은 bap-web의 [배경 그림](https://github.com/sspzoa/bap-web#배경-그림) 규칙에 맞춥니다.

코너 매퍼를 쓸 때는 Mongo `meal.time`과 `slot.title`이 같아야 합니다 (예: `"중식"`).

### 3. `MealProvider`

`index.ts`에서 `src/providers/shared/provider.ts`의 `createMealProvider`에 조회·갱신 함수를 넘깁니다. 코너형 주간표는 `createCornerProvider`를 사용하면 조회와 공개 변환을 재사용할 수 있습니다.

- `getMealData(date)` → **`PublicDayMenu`만**. raw Mongo `data`를 HTTP에 올리지 마세요.
- 조회는 `getCachedMealDataOrThrow` (`src/core/mealLookup.ts`) — 범위 밖은 `MealNotFoundError`, 범위 안 빈 날짜는 `MealNoOperationError`.
- 저장은 `MongoDBService.saveMealData` 또는 주간 일괄 처리용 `saveMeals` — envelope `{ _id, data, createdAt, updatedAt }`.
- 매퍼:
  - 급식 `breakfast/lunch/dinner` + regular/plus/simple → `cafeteriaToPublic`
  - `meals[].time` + `corners[]` → `cornerMenuToPublic`
  - 그 외는 `PublicDayMenu`만 맞추면 됩니다.
- 메뉴 사진 검색이 필요하면 `presentation.features.foodSearch: true` 와 `searchFood(db, foodName)`를 같이 구현합니다. Elysia `GET /:provider/search/:food`와 MCP `bap_search_food`가 이 훅을 재사용합니다.
- `src/http/app.ts`에 프로바이더 전용 경로를 추가하지 마세요. 표준 라우트는 `/:provider/health`, `/:provider/:date`, `/:provider/search/:food`입니다.

### 4. 등록

`src/providers/init.ts`에 `reg.register(createXxxProvider())`.

### 5. 테스트

파서·매퍼 단위 테스트를 넣고 `bun test`를 돌립니다. 라우트 계약은 `src/http/app.test.ts`에서 `app.handle`로 검증합니다. OCR은 고정 입력으로 검증합니다. 로컬 MongoDB 통합 테스트는 아래 절차로 실행합니다.

### 6. 프론트

기본은 **수정 없음**. 새 아이콘·배경이 필요할 때만 bap-web `public/icon`, `public/img`에 파일을 넣고 `presentation` URL을 맞춥니다. 상세는 [bap-web README](https://github.com/sspzoa/bap-web#새-사이트-추가).

### 체크리스트

- [ ] `getMealData`가 `PublicDayMenu`를 반환한다
- [ ] `presentation.meals` (id, title, icon, background, `activeUntilHour`)가 완전하다
- [ ] `init.ts`에만 등록했고 `src/http/app.ts`에 경로를 넣지 않았다
- [ ] 파서·매퍼 테스트가 있다
- [ ] bap-web에 프로바이더 id를 하드코딩하지 않았다
- [ ] `foodSearch`를 켜면 `searchFood`도 구현했다

## 디렉터리

```
src/
  core/          공통 타입, Mongo, publicMenu, 스케줄러
  http/          Elysia 라우트, 요청별 CORS·오류, 응답 스키마, OpenAPI 문서
  mcp/           MCP 도구·리소스 (프로바이더 레이어 재사용)
  providers/     프로바이더별 scrape·service·config
    shared/      DB 초기화, 게시글 조회, 주간 OCR 검증·캐시, 일괄 저장
  server.ts      프로바이더 init · listen · 스케줄러 · shutdown
  index.ts       진입점
```

## 테스트

```bash
bun run check
# 별도의 로컬 MongoDB가 실행 중일 때 통합 테스트 포함
BAP_TEST_MONGODB_URI=mongodb://127.0.0.1:27017 bun run check
```

기본 검사는 공개 응답, HTTP, MCP, 파서, OCR 스키마, 캐시, 스케줄러와 종료 처리를 검증합니다. 외부 OCR 호출은 없습니다. 통합 테스트는 `MONGODB_URI`와 별개로 루프백 주소의 임시 `bap_test_*` DB를 생성하고 종료 시 정리합니다.

## 배포

`bap-back`의 `main`에 푸시하면 GitHub 웹훅을 통해 **Dokploy**가 저장소의 `Dockerfile`로 API를 빌드하고 배포합니다. 웹은 별도 저장소 [bap-web](https://github.com/sspzoa/bap-web)에서 **Vercel**로 배포합니다.

배포 후 [OpenAPI 버전](https://api.밥.net/docs/openapi.json)과 `GET /{provider}/health`, `GET /{provider}/{YYYY-MM-DD}`를 함께 확인합니다. 웹과 API를 같이 출시할 때는 두 저장소의 버전을 맞추고 API를 먼저 배포합니다. 카탈로그가 bap-web의 새 아이콘이나 배경 파일을 가리키는 출시는 웹을 먼저 배포합니다.

로컬 Docker 실행

```bash
docker build -t bap-back .
docker run -p 3000:3000 \
  -e MONGODB_URI=... \
  -e MINDLOGIC_KEY=... \
  bap-back
```
