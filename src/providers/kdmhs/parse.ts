import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";
import { KDMHS_WEBSITE, MEAL_TYPES } from "@/providers/kdmhs/config";
import {
  type CafeteriaData,
  type CafeteriaWeekData,
  MEAL_IDS,
  MENU_SECTIONS,
  type ProcessedMeal,
} from "@/providers/kdmhs/types";
import { formatDate, isValidDate, parseLocalDate } from "@/utils/date";

/**
 * Allergy codes are `1.2.5` or `(5.6)`, including a trailing dot (`6.9.`).
 * A wrapped line is only those codes (`5.6`, `5.`). `2종시리얼` and `마.계토스트` stay.
 * The code may start the string; a dot counts as a non-digit, so a lookbehind-only
 * pattern would leave `5.` behind from `5.6`.
 */
const ALLERGY_NUMBERS = /\d{1,2}(?:\.\d{1,2})*\.?/;
const ALLERGY_TAIL = new RegExp(String.raw`(?:^|(?<=\D))${ALLERGY_NUMBERS.source}(?=(?:or|OR|$|\s|[,&/]))`, "g");
const ALLERGY_PARENS = new RegExp(String.raw`\(\s*${ALLERGY_NUMBERS.source}\s*\)`, "g");
const ALLERGY_ONLY = new RegExp(`^${ALLERGY_NUMBERS.source}$`);

function appendMenu(items: string[], line: string) {
  let start = 0;
  let depth = 0;
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === "(") depth++;
    if (line[i] === ")") depth = Math.max(0, depth - 1);
    if (i !== line.length && (line[i] !== "/" || depth > 0)) continue;

    const item = line.slice(start, i).replace(ALLERGY_PARENS, "").replace(ALLERGY_TAIL, "").replace(/\s+/g, " ").trim();
    if (item && !ALLERGY_ONLY.test(item)) items.push(item);
    start = i + 1;
  }
}

const createEmptyMeal = (): ProcessedMeal => ({ regular: [], simple: [], plus: [], image: "", kcal: 0 });

export const createEmptyDay = (): CafeteriaData => ({
  breakfast: createEmptyMeal(),
  lunch: createEmptyMeal(),
  dinner: createEmptyMeal(),
});

export function hasMenu(meal: ProcessedMeal) {
  return MENU_SECTIONS.some((section) => meal[section].length > 0);
}

export function isEmptyDay(day: CafeteriaData): boolean {
  return MEAL_IDS.every((id) => !hasMenu(day[id]));
}

const MEAL_LABELS = new Map<string, keyof CafeteriaData>([
  [MEAL_TYPES.BREAKFAST, "breakfast"],
  [MEAL_TYPES.LUNCH, "lunch"],
  [MEAL_TYPES.DINNER, "dinner"],
]);
const WEEKDAYS = "일월화수목금토";
const WEEKDAY_LABEL = /^[일월화수목금토](?:요일)?$/;
// Both "일 <br>2026-11-08" and "2026-11-08 (일)" occur in school calendars.
const DATE_LABEL =
  /^(?:([일월화수목금토])(?:요일)?)?(\d{4})[-./년](\d{1,2})[-./월](\d{1,2})[일.]?(?:\(([일월화수목금토])(?:요일)?\))?$/;

function schoolWeek(dateKey: string) {
  if (!isValidDate(dateKey)) throw new Error("Invalid menu date");
  const date = parseLocalDate(dateKey);
  date.setDate(date.getDate() - date.getDay());
  return Array.from(WEEKDAYS, () => {
    const day = formatDate(date);
    date.setDate(date.getDate() + 1);
    return day;
  });
}

function resolveColumns(headers: string[], week: string[]) {
  const weekdayOnly = headers.every((label) => WEEKDAY_LABEL.test(label));
  const dates = headers.map((label) => {
    if (weekdayOnly) return week[WEEKDAYS.indexOf(label[0])];

    const match = label.match(DATE_LABEL);
    if (!match) throw new Error("Invalid menu date header");
    const [, before, year, month, day, after] = match;
    const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (!isValidDate(date)) throw new Error("Invalid menu date header");
    const weekday = WEEKDAYS[week.indexOf(date)];
    if (!weekday) throw new Error("Menu date outside requested week");
    if ((before && before !== weekday) || (after && after !== weekday)) throw new Error("Invalid menu date weekday");
    return date;
  });
  if (new Set(dates).size !== dates.length) throw new Error("Duplicate menu date header");
  return { dates, weekdayOnly };
}

/** Resolve dates and rows inside the same table, even if the page also contains other calendars. */
function readTable($: cheerio.CheerioAPI, week: string[]) {
  for (const node of $("table")) {
    const table = $(node);
    const body = table.children("tbody").children("tr");
    const rows = [];
    for (const row of body) {
      const cells = $(row).children("th, td");
      const id = MEAL_LABELS.get(cells.first().text().replace(/\s+/g, ""));
      if (id && cells.length > 1) rows.push({ id, cells: cells.slice(1) });
    }
    if (!rows.length) continue;

    const head = table.children("thead").children("tr").last();
    const headers = (head.length ? head : body.first()).children("th, td");
    const width = rows[0].cells.length;
    if (width > 7 || rows.some(({ cells }) => cells.length !== width || cells.is("[colspan]:not([colspan='1'])"))) {
      throw new Error("Invalid meal row width");
    }
    const labels = headers.toArray().map((cell) => $(cell).text().replace(/\s+/g, ""));
    if (labels.length === width + 1 && !/\d/.test(labels[0]) && !WEEKDAY_LABEL.test(labels[0])) labels.shift();
    if (labels.length !== width) throw new Error("Invalid menu date column count");
    return { rows, ...resolveColumns(labels, week) };
  }
  throw new Error("No meal rows found on the school page");
}

function readImage(src: string | undefined) {
  if (!src) return "";
  try {
    const url = new URL(src, KDMHS_WEBSITE.BASE_URL);
    if (url.pathname.endsWith("/images/ad/fm/meal_icon.png")) return "";
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

/** Decode entities once via Cheerio and keep line breaks even inside inline formatting. */
function menuText(node: AnyNode): string {
  if (node.type === "text") return node.data;
  if (node.type !== "tag") return "";
  return node.name === "br" ? "\n" : node.children.map(menuText).join("");
}

function readMenu(cell: cheerio.Cheerio<Element>, meal: ProcessedMeal) {
  const paragraphs = cell.find("p:not(.fm_tit_p, .fm_img)").toArray();
  for (let i = paragraphs.length - 1; i >= 0; i--) {
    const text = menuText(paragraphs[i]).trim();
    if (!text || text.includes("상세보기")) continue;

    let section: (typeof MENU_SECTIONS)[number] = "regular";
    for (const part of text.split(/(<(?:셀프바|플러스바|간편식)>)|\n/)) {
      if (!part) continue;
      if (part === "<셀프바>" || part === "<플러스바>") section = "plus";
      else if (part === "<간편식>") section = "simple";
      else appendMenu(meal[section], part);
    }
    return;
  }
}

/** Calendar callers get a full weekday fallback. Imports only persist dates shown by the school. */
export function parseWeekHtml(
  html: string,
  dateKey: string,
  mode: "calendar" | "published" | "photos" = "calendar",
): CafeteriaWeekData {
  const week = schoolWeek(dateKey);
  const $ = cheerio.load(html);
  const { rows, dates, weekdayOnly } = readTable($, week);
  const weekData: CafeteriaWeekData = {};

  for (const [index, date] of dates.entries()) {
    if (mode === "photos" && date !== dateKey) continue;
    const day = createEmptyDay();
    for (const { id, cells } of rows) {
      const cell = cells.eq(index);
      const meal = day[id];
      const kcal = cell
        .find(".fm_tit_p")
        .first()
        .text()
        .replaceAll(",", "")
        .match(/\d+(?:\.\d+)?/);
      const calories = Number(kcal?.[0]);
      if (Number.isFinite(calories) && calories > 0) meal.kcal = calories;
      meal.image = readImage(cell.find(".fm_img img").first().attr("src")?.trim()) || meal.image;
      if (mode === "photos") continue;

      // A duplicate row can contain only a photo. Replace menus only with actual menu text.
      const parsed = hasMenu(meal) ? createEmptyMeal() : meal;
      readMenu(cell, parsed);
      if (parsed !== meal && hasMenu(parsed)) day[id] = { ...parsed, kcal: meal.kcal, image: meal.image };
    }
    weekData[date] = day;
  }

  if (mode === "photos") return weekData;
  const hasData = Object.values(weekData).some(
    (day) => !isEmptyDay(day) || MEAL_IDS.some((id) => day[id].image || day[id].kcal),
  );
  if (!hasData && !rows.some(({ cells }) => cells.text().includes("상세보기"))) {
    throw new Error("No recognized meal content on the school page");
  }

  if (mode === "published" || !weekdayOnly) return weekData;
  return Object.fromEntries(week.map((date) => [date, weekData[date] ?? createEmptyDay()]));
}
