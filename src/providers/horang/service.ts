import type { MongoDBService } from "@/core/mongodb";
import { HORANG_CONFIG } from "@/providers/horang/config";
import { readWeek } from "@/providers/horang/ocr";
import { fetchArticleList, findArticleForDate, type HorangArticle } from "@/providers/horang/scrape";
import { enumerateWeekdays } from "@/providers/shared/scrape";
import { fetchWeeklyArticles, refreshWeeks, type WeeklyRefreshOptions } from "@/providers/shared/weeklyRefresh";
import type { ScheduleEntry } from "@/providers/types";
import { formatDate, getWeekDates, parseLocalDate, seoulDate } from "@/utils/date";

export async function runHorangRefresh(
  db: MongoDBService,
  refreshType: ScheduleEntry["refreshType"],
  {
    now = parseLocalDate(seoulDate()),
    fetchList = fetchArticleList,
    readMenu = readWeek,
  }: WeeklyRefreshOptions<HorangArticle> = {},
): Promise<void> {
  const today = formatDate(now);
  const nextWeek = new Date(now);
  nextWeek.setDate(now.getDate() + 7);
  const dates = refreshType === "all" ? [...getWeekDates(today), ...getWeekDates(formatDate(nextWeek))] : [today];
  // Regular posts cover Monday–Friday. A missing Saturday alone does not warrant another request.
  const articles = await fetchWeeklyArticles(fetchList, (first) =>
    dates.some((date) => parseLocalDate(date).getDay() < 6 && !findArticleForDate(first, date)),
  );

  const selected = new Map<string, HorangArticle>();
  for (const date of dates) {
    const article = findArticleForDate(articles, date);
    if (article) selected.set(article.logNo, article);
  }

  // Decide ownership before OCR so a failed revision cannot be replaced by an older post.
  const jobs = Array.from(selected.values(), (article) => {
    const saveDates = enumerateWeekdays(article.weekStart, article.weekEnd).filter(
      (date) => findArticleForDate(articles, date)?.logNo === article.logNo,
    );
    return { article, saveDates: new Set(saveDates) };
  });
  await refreshWeeks(db, HORANG_CONFIG, jobs, readMenu);
}
