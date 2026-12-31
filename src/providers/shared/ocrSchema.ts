import { zodFunction } from "openai/helpers/zod";
import * as z from "zod/v4";
import type { CornerMealSource } from "@/core/publicMenu";

// Derive the strict tool contract and validate gateway output with the same schema.
const corner = z.strictObject({
  name: z.string().describe("코너 이름"),
  price: z.string().describe("코너 가격, 숫자와 콤마만 (예: '6,500'). 표기가 없으면 빈 문자열 ''"),
  items: z.array(z.string()).describe("메뉴 품목 이름 목록. 가격/원산지/빈 줄 제외, 대표 메뉴를 맨 앞에"),
});
function menuContract(times: ("조식" | "중식" | "석식")[]) {
  const meal = z.strictObject({
    time: z.enum(times),
    operatingHours: z.string().describe("운영 시간 (예: '11:30~14:00'). 표기가 없으면 빈 문자열 ''"),
    corners: z.array(corner),
  });
  const day = z.strictObject({
    date: z.string().describe("YYYY-MM-DD 형식의 날짜"),
    meals: z.array(meal),
  });
  const schema = z.strictObject({ days: z.array(day) });
  const tool = zodFunction({
    name: "submit_weekly_menu",
    description: "주간 식단표 이미지에서 추출한 메뉴를 날짜별로 제출합니다.",
    parameters: schema,
  });
  return { schema, tool };
}

const standard = menuContract(["중식", "석식"]);
const withBreakfast = menuContract(["조식", "중식", "석식"]);
export const menuTool = standard.tool;
export const breakfastMenuTool = withBreakfast.tool;

export type OcrResult = z.infer<typeof standard.schema>;
export type WeeklyMeals = Map<string, CornerMealSource[]>;

export function assertWeekDates(menus: WeeklyMeals, dates: readonly string[]): void {
  if (menus.size !== dates.length || dates.some((date) => !menus.has(date))) {
    throw new Error("Weekly OCR dates do not match the article");
  }
}

export function parseWeeklyMenu(input: unknown, dates: readonly string[], includeBreakfast = false) {
  const data = (includeBreakfast ? withBreakfast : standard).schema.parse(input);
  const byDate = new Map<string, CornerMealSource[]>();
  for (const { date, meals } of data.days) {
    if (byDate.has(date)) throw new Error(`Duplicate OCR date: ${date}`);
    if (new Set(meals.map(({ time }) => time)).size !== meals.length) {
      throw new Error(`Duplicate OCR meal time for ${date}`);
    }
    for (const { corners } of meals) {
      const names = corners.map(({ name }) => name.trim());
      if (names.includes("") || new Set(names).size !== names.length) {
        throw new Error(`Invalid or duplicate OCR corner for ${date}`);
      }
    }
    byDate.set(
      date,
      meals.map(({ time, operatingHours, corners }) => ({
        time,
        operatingHours: operatingHours.trim() || null,
        corners: corners.map(({ name, price, items }) => ({ name: name.trim(), price: price.trim() || null, items })),
      })),
    );
  }
  assertWeekDates(byDate, dates);
  return { data, menus: byDate };
}
