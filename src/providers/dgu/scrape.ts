import { DFLEX_BOARD } from "@/providers/dgu/config";
import type { WeekRange } from "@/providers/shared/scrape";
import { createDonggukBoard, operatingWeek } from "@/providers/shared/scrapeDongguk";

const ISO_WEEK_RANGE = /\[\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})\s*\]/;
const DOTTED_WEEK_RANGE = /\[\s*(\d{4}\.\d{2}\.\d{2})\.\s*~\s*(\d{4}\.\d{2}\.\d{2})\.\s*\]/;

export function parseWeekRange(title: string): WeekRange | null {
  const match = title.match(ISO_WEEK_RANGE) ?? title.match(DOTTED_WEEK_RANGE);
  if (!match) return null;
  return operatingWeek(match[1].replaceAll(".", "-"), match[2].replaceAll(".", "-"));
}

export const { parseArticleList, fetchArticleList, fetchArticleImageUrl } = createDonggukBoard(
  DFLEX_BOARD,
  parseWeekRange,
);
