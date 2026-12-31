import * as cheerio from "cheerio";
import { fetchText, type WeekRange, weekRange } from "@/providers/shared/scrape";
import { weekMonday } from "@/utils/date";

export interface DonggukArticle extends WeekRange {
  seq: number;
  title: string;
}

export function operatingWeek(start: string, end: string): WeekRange | null {
  const range = weekRange(start, end);
  if (!range || weekMonday(start) !== weekMonday(end)) return null;
  return range;
}

/** Both boards use the same CMS, with either goDetail(seq) or a direct article link. */
export function createDonggukBoard(boardUrl: string, parseWeekRange: (title: string) => WeekRange | null) {
  const { origin, pathname } = new URL(boardUrl);
  const detailPath = `${pathname}/detail/`;
  const headers = { Accept: "text/html" };

  function parseArticleList(html: string): DonggukArticle[] {
    const $ = cheerio.load(html);
    const articles = new Map<number, DonggukArticle>();
    $(`.board_list li a[onclick], a[href^="${detailPath}"]`).each((_, el) => {
      const link = $(el);
      const href = link.attr("href");
      const id = href?.startsWith(detailPath)
        ? href.slice(detailPath.length).match(/^(\d+)(?:[?#]|$)/)?.[1]
        : link.attr("onclick")?.match(/goDetail\((\d+)\)/)?.[1];
      const seq = Number(id);
      if (!Number.isSafeInteger(seq) || seq <= 0 || articles.has(seq)) return;
      const title = (link.find(".tit").text() || link.text()).replace(/\s+/g, " ").trim();
      const range = parseWeekRange(title);
      if (range) articles.set(seq, { seq, title, ...range });
    });
    return [...articles.values()];
  }

  async function fetchArticleList(pageIndex = 1) {
    return parseArticleList(await fetchText(`${boardUrl}/list?pageIndex=${pageIndex}`, headers));
  }

  function parseArticleImageUrl(html: string): string | null {
    const $ = cheerio.load(html);
    const src = $(".view_cont img").first().attr("src");
    if (!src) return null;
    const image = new URL(src, origin);
    return image.origin === origin ? image.href : null;
  }

  async function fetchArticleImageUrl(seq: number) {
    return parseArticleImageUrl(await fetchText(`${boardUrl}/detail/${seq}`, headers));
  }

  return { parseArticleList, fetchArticleList, parseArticleImageUrl, fetchArticleImageUrl };
}
