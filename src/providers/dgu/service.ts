import { DGU_CONFIG } from "@/providers/dgu/config";
import { readWeek } from "@/providers/dgu/ocr";
import { fetchArticleList } from "@/providers/dgu/scrape";
import { createWeeklyRefresh } from "@/providers/shared/weeklyRefresh";

export const runDguRefresh = createWeeklyRefresh(DGU_CONFIG, fetchArticleList, readWeek);
