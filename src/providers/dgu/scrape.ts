import * as cheerio from "cheerio";
import { DFLEX_WEBSITE } from "@/providers/dgu/config";
import { fetchText, type WeekRange, weekRange } from "@/providers/shared/scrape";
import { weekMonday } from "@/utils/date";

const ISO_WEEK_RANGE = /\[\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})\s*\]/;
const DOTTED_WEEK_RANGE = /\[\s*(\d{4}\.\d{2}\.\d{2})\.\s*~\s*(\d{4}\.\d{2}\.\d{2})\.\s*\]/;

export interface DflexArticle extends WeekRange {
  seq: number;
  title: string;
}

export function parseWeekRange(title: string): WeekRange | null {
  const match = title.match(ISO_WEEK_RANGE) ?? title.match(DOTTED_WEEK_RANGE);
  if (!match) return null;
  const range = weekRange(match[1].replaceAll(".", "-"), match[2].replaceAll(".", "-"));
  if (!range || weekMonday(range.weekStart) !== weekMonday(range.weekEnd)) return null;
  return range;
}

/** Fetch one page of the FOODDFLEX board and parse the weekly-menu articles. */
export async function fetchArticleList(pageIndex = 1): Promise<DflexArticle[]> {
  const url = `${DFLEX_WEBSITE.BASE_URL}${DFLEX_WEBSITE.LIST_PATH}?pageIndex=${pageIndex}`;
  return parseArticleList(await fetchText(url, { Accept: "text/html" }));
}

export function parseArticleList(html: string): DflexArticle[] {
  const $ = cheerio.load(html);
  const articles = new Map<number, DflexArticle>();
  $(".board_list li a").each((_, el) => {
    const onclick = $(el).attr("onclick") || "";
    const seqMatch = onclick.match(/goDetail\((\d+)\)/);
    if (!seqMatch) return;
    const seq = Number(seqMatch[1]);
    if (!Number.isSafeInteger(seq) || seq <= 0 || articles.has(seq)) return;

    const title = $(el).find(".tit").text().replace(/\s+/g, " ").trim();
    const range = parseWeekRange(title);
    if (!range) return;

    articles.set(seq, { seq, title, ...range });
  });

  return [...articles.values()];
}

/** Keep the newest revision per operating week, independently of pagination order. */
export function articlesByWeek(articles: DflexArticle[]) {
  const weeks = new Map<string, DflexArticle>();
  for (const article of articles) {
    const monday = weekMonday(article.weekStart);
    const previous = weeks.get(monday);
    if (!previous || article.seq > previous.seq) weeks.set(monday, article);
  }
  return weeks;
}

/** Extract the embedded weekly-menu image URL from an article's detail page. */
export async function fetchArticleImageUrl(seq: number): Promise<string | null> {
  const url = `${DFLEX_WEBSITE.BASE_URL}${DFLEX_WEBSITE.DETAIL_PATH}/${seq}`;
  const html = await fetchText(url, { Accept: "text/html" });
  const $ = cheerio.load(html);

  const src = $(".view_cont img").first().attr("src");
  if (!src) return null;

  const image = new URL(src, DFLEX_WEBSITE.BASE_URL);
  return image.protocol === "http:" || image.protocol === "https:" ? image.href : null;
}
