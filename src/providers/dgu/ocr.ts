import type { MongoDBService } from "@/core/mongodb";
import { fetchArticleImageUrl } from "@/providers/dgu/scrape";
import { extractWeeklyMenu } from "@/providers/shared/ocr";
import type { DonggukArticle } from "@/providers/shared/scrapeDongguk";

const instructions = [
  "이 이미지는 동국대학교 경영관 D-Flex 학식의 한 주간 식단표입니다.",
  "표의 가로(열)는 요일, 세로(행)는 식사 시간(중식·석식)과 코너입니다.",
  "중식은 보통 '일반식(A코너)'과 '특식(B코너)' 두 코너, 석식은 단일 코너입니다.",
  "각 칸에는 대표 메뉴, 그 아래 품목들이 들어 있고, 행 라벨 쪽에 코너 가격과 운영 시간이 있습니다.",
];

export async function readWeek(article: DonggukArticle, dates: string[], db: MongoDBService) {
  return extractWeeklyMenu(db, await fetchArticleImageUrl(article.seq), dates, instructions);
}
