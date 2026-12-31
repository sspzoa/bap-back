import { describe, expect, test } from "bun:test";
import { parseArticleImageUrl, parseArticleList, parseWeekRange } from "./scrape";

describe("남산학사 주간식단표", () => {
  test("reads the linked article number and both years, ignoring notices and duplicate links", () => {
    const title = "동국대학교 남산학사 기숙사식당 주간 식단표 12월 5주차 (26.12.28~27.01.01)";
    const link = `<a href="/article/food/detail/219561?pageIndex=1&">\n ${title} \n</a>`;
    const html = `<a href="#none" onclick="goDetail(212771);">운영 시간 안내</a>
      ${link}${link}
      <a href="/article/food/detail/0">${title}</a>
      <a href="/article/notice/detail/219565">${title}</a>
      <a href="/article/food/detail/219571">휴무 안내 (26.12.28~27.01.01)</a>`;
    expect(parseArticleList(html)).toEqual([{ seq: 219561, title, weekStart: "2026-12-28", weekEnd: "2027-01-01" }]);
  });

  test("accepts spacing variations but not invalid dates or different operating weeks", () => {
    expect(parseWeekRange("주간식단표 ( 27.01.04 ~ 27.01.08 )")).toEqual({
      weekStart: "2027-01-04",
      weekEnd: "2027-01-08",
    });
    for (const range of ["26.12.32~27.01.01", "26.12.31~26.12.28", "26.12.31~27.01.04"]) {
      expect(parseWeekRange(`주간 식단표 (${range})`)).toBeNull();
    }
  });

  test("resolves the first embedded menu and ignores other images or untrusted sources", () => {
    const html = `<img src="/logo.png"><div class="view_cont">
      <img alt="1" src="/cmmn/fileView?path=/ckeditor//food&amp;physical=1797899476914.png&amp;contentType=image">
      <img alt="2" src="/other.png"></div>`;
    expect(parseArticleImageUrl(html)).toBe(
      "https://dorm.dongguk.edu/cmmn/fileView?path=/ckeditor//food&physical=1797899476914.png&contentType=image",
    );
    expect(parseArticleImageUrl('<div class="view_cont"><img src="//example.com/other.png"></div>')).toBeNull();
    expect(parseArticleImageUrl('<div class="view_files"><a href="weekly.pdf"></a></div>')).toBeNull();
  });
});
