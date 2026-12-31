import { describe, expect, test } from "bun:test";
import { parseClosedFloors, parseCoopWeek } from "./scrape";

const thursday = "2026-12-31";
const header = ["12월 27일", "12월 28일", "12월 29일", "12월 30일", "12월 31일", "01월 01일", "01월 02일"];
const table = (rows: string) => `<div id="sdetail">
  <table><tr><td><span class="menu_date">2026.12.27 ~ 2027.01.02</span></td></tr></table>
  <table><tr><td colspan="2">코너</td>${header.map((day) => `<td>${day}</td>`).join("")}</tr>${rows}</table></div>`;
const section = (name: string) => `<tr><td class="menu_st" colspan="9">${name}</td></tr>`;
function row(labels: string, menu: string, index = 4) {
  const cells = header.map((_, i) => `<td>${i === index ? menu : ""}</td>`);
  return `<tr>${labels}${cells.join("")}</tr>`;
}
function pair(label: string, lunch: string, dinner: string) {
  return row(`<td rowspan="2">${label}</td><td>중식</td>`, lunch) + row("<td>석식</td>", dinner);
}

describe("상록원 주간 식단", () => {
  test("respects row spans and excludes hidden sections, other campuses and notices", () => {
    const week = parseCoopWeek(
      table(
        section("상록원3층식당") +
          pair(
            "집<br>밥",
            "김치볶음밥<br>(닭:국내산)<br>샐러드<br><span>￦ 7,000</span>",
            "만두국(뚝)<br>(소;호주산)<br>₩7000",
          ) +
          pair("한<br>그<br>릇", "방중 휴무", "교내행사로 휴무<br>*솥밥식당 18시까지 연장 운영*") +
          `<!--${section("상록원2층식당")}-->` +
          section("누리터 식당(일산캠퍼스)") +
          pair("누리밥상", "다른 식당", "다른 메뉴"),
      ),
    );
    expect([...week.keys()]).toEqual(["third"]);
    const days = week.get("third")!;
    expect(days.size).toBe(7);
    expect(days.get(thursday)?.meals).toEqual([
      {
        time: "중식",
        operatingHours: null,
        corners: [{ name: "집밥", price: "7,000", items: ["김치볶음밥", "샐러드"] }],
      },
      { time: "석식", operatingHours: null, corners: [{ name: "집밥", price: "7,000", items: ["만두국(뚝)"] }] },
    ]);
    expect(days.get("2027-01-01")?.meals).toEqual([]);
  });

  test("keeps 1F opening times, splits at breaks and excludes lunch-only noodles from dinner", () => {
    const week = parseCoopWeek(
      table(
        section("상록원 1층식당(솥앤누들)") +
          row(
            '<td rowspan="2" colspan="2">메<br>뉴</td>',
            "****솥밥****<br>10:30~18:30<br>(15:00~16:00 휴게시간)<br>삼겹솥밥 6000원<br>12:00~18:30<br>연어솥밥<br>7,000원<br>쌀:국내산",
          ) +
          row("", "****누들****<br>11:00~14:00<br>꼬치어묵우동 5,500원"),
      ),
    );
    const meals = week.get("first")!.get(thursday)!.meals;
    expect(meals[0].corners.map((c) => c.name)).toEqual([
      "솥밥 · 10:30~15:00",
      "솥밥 · 12:00~15:00",
      "누들 · 11:00~14:00",
    ]);
    expect(meals[0].corners[0].items).toEqual(["삼겹솥밥 6,000원"]);
    expect(meals[1].corners).toEqual([
      { name: "솥밥 · 16:00~18:30", price: null, items: ["삼겹솥밥 6,000원", "연어솥밥 7,000원"] },
    ]);
  });

  test("distinguishes set prices, individual prices, and origin notes on 2F", () => {
    const week = parseCoopWeek(
      table(
        section("상록원2층식당") +
          pair("일<br>품", "11:00~14:00<br>오므라이스<br>*자율배식*<br>￦ 4,500<br>돼지:국내산", "") +
          pair("양식", "치즈돈까스(돼지:국내산)6300원<br>치즈오븐파스타 6500원(한정판매)", "") +
          pair("뚝배기", "-더진국-<br>순대국밥6,800원<br>얼큰국밥<br>7,000원", ""),
      ),
    );
    expect(week.get("second")!.get(thursday)!.meals[0].corners).toEqual([
      { name: "일품 · 11:00~14:00", price: "4,500", items: ["오므라이스"] },
      { name: "양식", price: null, items: ["치즈돈까스 6,300원", "치즈오븐파스타 6,500원(한정판매)"] },
      { name: "뚝배기 · 더진국", price: null, items: ["순대국밥 6,800원", "얼큰국밥 7,000원"] },
    ]);
  });

  test("rejects a shifted date header or truncated row before writing under the wrong date", () => {
    const html = table(section("상록원3층식당") + pair("집밥", "밥", "국"));
    expect(() => parseCoopWeek(html.replace("01월 01일", "01월 02일"))).toThrow("dates");
    expect(() => parseCoopWeek(html.replace("<td>밥</td>", ""))).toThrow("row");
    expect(() => parseCoopWeek(html.slice(0, html.indexOf("<tr><td>석식")))).toThrow("Incomplete");
    expect(parseCoopWeek(table("")).size).toBe(0);
  });

  test("only confirms explicit closures for today's Seoul date", () => {
    const html = `<div id="sdetail"><span class="menu_date">12월 31일</span>
      <table>${section("상록원2층식당")}</table><table><tr><td colspan="5">휴무</td></tr></table>
      <table>${section("상록원3층식당")}</table><table><tr><td>방중 휴무</td></tr></table></div>`;
    expect(parseClosedFloors(html, thursday)).toEqual(["second"]);
    expect(parseClosedFloors(html, "2027-01-01")).toEqual([]);
  });
});
