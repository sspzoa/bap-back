import type { MongoDBService } from "@/core/mongodb";
import { NAMSAN_CONFIG } from "@/providers/dgu-namsan/config";
import { fetchArticleImageUrl, fetchArticleList } from "@/providers/dgu-namsan/scrape";
import { extractWeeklyMenu } from "@/providers/shared/ocr";
import type { DonggukArticle } from "@/providers/shared/scrapeDongguk";
import { createWeeklyRefresh } from "@/providers/shared/weeklyRefresh";

const instructions = [
  "이 이미지는 동국대학교 남산학사 기숙사식당의 주간메뉴표입니다.",
  "열은 요일, 행은 조식(천원의 아침밥), 중식(일반식), 석식(일반식) 순입니다.",
  "맨 왼쪽 두 열에서 식사별 운영 시간과 코너 이름, 가격을 읽으세요. 방학 중 중식 시간 단축에 유의하세요.",
  "미운영으로 병합된 칸은 해당 요일의 그 식사만 제외하고, 공휴일 그림으로 채워진 열은 식사가 없습니다.",
  "주간메뉴표가 아니거나 표 머리글의 날짜가 요청 날짜와 다르면 days를 비워 두세요.",
];

async function readWeek(article: DonggukArticle, dates: string[], db: MongoDBService) {
  return extractWeeklyMenu(db, await fetchArticleImageUrl(article.seq), dates, instructions, {
    includeBreakfast: true,
  });
}

export const runNamsanRefresh = createWeeklyRefresh(NAMSAN_CONFIG, fetchArticleList, readWeek);
