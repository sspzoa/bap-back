import type { MongoDBService } from "@/core/mongodb";
import { fetchArticleImageUrl, type HorangArticle, NAVER_IMAGE_HEADERS } from "@/providers/horang/scrape";
import { extractWeeklyMenu } from "@/providers/shared/ocr";

const instructions = [
  "이 이미지는 호랑에듀 구내식당(horang-edu)의 한 주간 식단표입니다.",
  "표의 가로(열)는 요일(월~금), 세로(행)는 식사 시간(점심·저녁)과 코너입니다.",
  "점심(중식)은 보통 '자율배식'과 'Take-Out' 두 코너, 저녁(석식)은 보통 '도시락'과 '샐러데이' 두 코너입니다.",
  "자율배식의 대표 메뉴는 빨간 점으로 표시되어 있습니다. 표에 있는 코너는 모두 추출하세요.",
  "표의 '점심'은 중식, '저녁'은 석식입니다. 음식 이름에서 테마/이벤트 배너는 제외하세요.",
];

export async function readWeek(article: HorangArticle, dates: string[], db: MongoDBService) {
  return extractWeeklyMenu(db, await fetchArticleImageUrl(article.logNo), dates, instructions, NAVER_IMAGE_HEADERS);
}
