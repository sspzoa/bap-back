import * as cheerio from "cheerio";
import * as z from "zod/v4";
import { HORANG_BLOG } from "@/providers/horang/config";
import { fetchText, type WeekRange, weekRange } from "@/providers/shared/scrape";

const NAVER_HEADERS = { Referer: "https://blog.naver.com/" };
export const NAVER_IMAGE_HEADERS = { ...NAVER_HEADERS, Accept: "image/webp,image/png,image/jpeg,image/gif" };

/** 2026.08.24~08.28 / 2026.07.13~07.17 / 2025.3.3-3.7 */
const WEEK_RANGE = /(\d{4})\.(\d{1,2})\.(\d{1,2})\s*[~～-]\s*(\d{1,2})\.(\d{1,2})/;

export interface HorangArticle extends WeekRange {
  logNo: string;
  title: string;
}

const postList = z.object({ postList: z.array(z.unknown()) });
const postTitle = z.object({
  logNo: z.union([z.string().regex(/^[1-9]\d*$/), z.int().positive().transform(String)]),
  title: z.string(),
});
const compareLogNumbers = new Intl.Collator("en", { numeric: true }).compare;

function pad2(value: string): string {
  return value.padStart(2, "0");
}

export function decodePostTitle(encoded: string): string {
  const title = encoded.replace(/\+/g, " ");
  try {
    return decodeURIComponent(title);
  } catch {
    // A literal percent sign in a plain title should not invalidate the entire page.
    return title;
  }
}

export function parseWeekRange(title: string): WeekRange | null {
  if (!title.includes("주간메뉴표")) return null;

  const match = title.match(WEEK_RANGE);
  if (!match) return null;

  const startYear = Number.parseInt(match[1], 10);
  const startMonth = Number.parseInt(match[2], 10);
  const endMonth = Number.parseInt(match[4], 10);
  const endYear = endMonth < startMonth ? startYear + 1 : startYear;

  return weekRange(
    `${startYear}-${pad2(match[2])}-${pad2(match[3])}`,
    `${endYear}-${pad2(match[4])}-${pad2(match[5])}`,
  );
}

/** Naver thumbnails 404 without a size suffix; blogfiles hosts the original. */
export function toOriginalImageUrl(src: string): string {
  const withoutQuery = src.split("?")[0];
  return withoutQuery
    .replace("://mblogthumb-phinf.pstatic.net/", "://blogfiles.pstatic.net/")
    .replace("://blogthumb.pstatic.net/", "://blogfiles.pstatic.net/");
}

/** Fetch one page of the 호랑에듀 구내식당 메뉴표 category and keep weekly-menu posts. */
export async function fetchArticleList(page = 1): Promise<HorangArticle[]> {
  const params = new URLSearchParams({
    blogId: HORANG_BLOG.BLOG_ID,
    viewdate: "",
    currentPage: String(page),
    categoryNo: String(HORANG_BLOG.CATEGORY_NO),
    parentCategoryNo: "",
    countPerPage: "10",
  });
  const body = await fetchText(`${HORANG_BLOG.LIST_URL}?${params.toString()}`, {
    ...NAVER_HEADERS,
    Accept: "application/json",
  });
  return parseArticleList(body);
}

export function parseArticleList(body: string): HorangArticle[] {
  const payload = postList.parse(JSON.parse(body.replace(/\\'/g, "'")));
  const articles = new Map<string, HorangArticle>();
  for (const row of payload.postList) {
    const post = postTitle.safeParse(row);
    if (!post.success || articles.has(post.data.logNo)) continue;
    const title = decodePostTitle(post.data.title);
    const range = parseWeekRange(title);
    if (range) articles.set(post.data.logNo, { logNo: post.data.logNo, title, ...range });
  }
  return [...articles.values()];
}

/** Find the article whose operating week contains the given date. */
export function findArticleForDate(articles: HorangArticle[], date: string): HorangArticle | null {
  let latest: HorangArticle | null = null;
  for (const article of articles) {
    if (article.weekStart > date || date > article.weekEnd) continue;
    if (!latest || compareLogNumbers(article.logNo, latest.logNo) > 0) latest = article;
  }
  return latest;
}

/** Extract the weekly-menu image URL from a blog post. */
export async function fetchArticleImageUrl(logNo: string): Promise<string | null> {
  const url = `${HORANG_BLOG.POST_VIEW_URL}?blogId=${HORANG_BLOG.BLOG_ID}&logNo=${logNo}`;
  const html = await fetchText(url, { ...NAVER_HEADERS, Accept: "text/html" });
  const $ = cheerio.load(html);

  const linkdata = $(".se-main-container .se-image .se-module-image-link").first().attr("data-linkdata");
  if (linkdata) {
    try {
      const parsed: unknown = JSON.parse(linkdata);
      if (parsed && typeof parsed === "object" && "src" in parsed && typeof parsed.src === "string" && parsed.src) {
        return toOriginalImageUrl(parsed.src);
      }
    } catch {
      // fall through to img src
    }
  }

  const img = $(".se-main-container .se-image-resource").first();
  const src = img.attr("data-lazy-src") ?? img.attr("src");
  return src ? toOriginalImageUrl(src) : null;
}
