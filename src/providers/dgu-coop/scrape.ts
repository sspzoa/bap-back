import { load } from "cheerio";
import type { CoopSite } from "@/providers/dgu-coop/config";
import { addFirstFloorMenu, addSetMenu } from "@/providers/dgu-coop/menu";
import type { CornerDayMenu } from "@/providers/shared/provider";
import { enumerateWeekdays, weekRange } from "@/providers/shared/scrape";
import { parseLocalDate } from "@/utils/date";
import { fetchWithRetry } from "@/utils/fetch";

const BOARD = "https://dgucoop.dongguk.edu:44649/store/store.php?w=4";
const floors = ["first", "second", "third"] as const;
export type CoopWeek = Map<CoopSite, Map<string, CornerDayMenu>>;

function fetchPage(path: string) {
  return fetchWithRetry(`${BOARD}${path}`, {
    headers: { Accept: "text/html" },
    parser: async (response) => new TextDecoder("euc-kr").decode(await response.arrayBuffer()),
  });
}

export async function fetchCoopWeek(offset: number): Promise<CoopWeek> {
  return parseCoopWeek(await fetchPage(`&l=2&j=${offset}`));
}

function floorOf(text: string): CoopSite | undefined {
  const floor = text.match(/상록원\s*([123])\s*층/);
  return floor ? floors[Number(floor[1]) - 1] : undefined;
}

// During breaks the weekly table omits entire floors. Only the daily page
// explicitly marks a closure, and that status applies to the displayed date.
export function parseClosedFloors(html: string, today: string) {
  const $ = load(html);
  const date = $("#sdetail .menu_date")
    .first()
    .text()
    .match(/(\d+)월\s*(\d+)일/);
  const day = parseLocalDate(today);
  if (!date || +date[1] !== day.getMonth() + 1 || +date[2] !== day.getDate()) return [];
  const closed: CoopSite[] = [];
  for (const label of $("#sdetail .menu_st")) {
    const site = floorOf($(label).text());
    const status = $(label).closest("table").next("table").find("td[colspan]").text().trim();
    if (site && status === "휴무") closed.push(site);
  }
  return closed;
}

export async function fetchClosedFloors(today: string) {
  return parseClosedFloors(await fetchPage(""), today);
}

function weekDates(title: string, headers: string[]) {
  const match = title.match(/(\d{4}\.\d{2}\.\d{2})\s*~\s*(\d{4}\.\d{2}\.\d{2})/);
  const range = match && weekRange(match[1].replaceAll(".", "-"), match[2].replaceAll(".", "-"));
  if (!range) throw new Error("Missing or invalid co-op week");
  const dates = enumerateWeekdays(range.weekStart, range.weekEnd);
  const aligned = dates.every((date, index) => {
    const header = headers[index]?.match(/(\d+)월\s*(\d+)일/);
    const day = parseLocalDate(date);
    return header && Number(header[1]) === day.getMonth() + 1 && Number(header[2]) === day.getDate();
  });
  if (!aligned || dates.length !== 7 || headers.length !== 7) throw new Error("Misaligned co-op dates");
  return dates;
}

export function parseCoopWeek(html: string): CoopWeek {
  const $ = load(html);
  const heading = $("#sdetail .menu_date").first();
  const rows = heading.closest("table").next("table").children("tbody").children("tr");
  const headers = rows.first().children("td").slice(1).toArray();
  const dates = weekDates(
    heading.text(),
    headers.map((cell) => $(cell).text()),
  );
  const result: CoopWeek = new Map();
  let site: CoopSite | undefined;
  let corner = "";
  let remaining = 0;

  // Only parse visible Seoul sections. The same table also contains other campuses.
  for (const row of rows.slice(1).toArray()) {
    const cells = $(row).children("td");
    const label = cells.filter(".menu_st");
    if (label.length) {
      if (remaining !== 0) throw new Error("Incomplete co-op section");
      site = floorOf(label.text());
      if (site) result.set(site, new Map(dates.map((date) => [date, { meals: [] }])));
      continue;
    }
    if (!site) continue;

    // The first column spans both meal rows (all seven menu rows on 1F).
    const startsCorner = remaining === 0;
    if (startsCorner) {
      remaining = Number(cells.first().attr("rowspan") ?? 1);
      if (!Number.isSafeInteger(remaining) || remaining < 1) throw new Error("Invalid corner row span");
      corner = cells.first().text().replace(/\s/g, "");
    }
    const leading = (site === "first" ? 0 : 1) + Number(startsCorner);
    if (!corner || cells.length !== leading + 7) throw new Error("Misaligned co-op menu row");
    remaining--;
    const mealLabel = cells.eq(leading - 1);
    const time = site === "first" ? null : mealLabel.text().trim();
    if (time !== null && time !== "중식" && time !== "석식") throw new Error(`Unknown co-op meal: ${time}`);
    const days = result.get(site)!;
    for (const [index, cell] of cells.slice(leading).toArray().entries()) {
      const day = days.get(dates[index])!;
      $(cell).find("br").replaceWith("\n");
      const text = $(cell).text();
      if (time === null) addFirstFloorMenu(day, text);
      else addSetMenu(day, time, corner, text);
    }
  }
  if (remaining !== 0) throw new Error("Incomplete co-op section");
  return result;
}
