import { NAMSAN_BOARD } from "@/providers/dgu-namsan/config";
import type { WeekRange } from "@/providers/shared/scrape";
import { createDonggukBoard, operatingWeek } from "@/providers/shared/scrapeDongguk";

const DATES = /\(\s*(\d{2}\.\d{2}\.\d{2})\s*~\s*(\d{2}\.\d{2}\.\d{2})\s*\)/;

export function parseWeekRange(title: string): WeekRange | null {
  const match = title.match(DATES);
  if (!match || !/주간\s*식단표/.test(title)) return null;
  return operatingWeek(`20${match[1].replaceAll(".", "-")}`, `20${match[2].replaceAll(".", "-")}`);
}

export const { parseArticleList, fetchArticleList, parseArticleImageUrl, fetchArticleImageUrl } = createDonggukBoard(
  NAMSAN_BOARD,
  parseWeekRange,
);
