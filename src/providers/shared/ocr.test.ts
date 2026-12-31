import { describe, expect, test } from "bun:test";
import { createDguProvider } from "@/providers/dgu";
import { extractWeeklyMenu } from "./ocr";
import { parseWeeklyMenu } from "./ocrSchema";

const date = "2026-12-31";
const lunch = {
  time: "중식",
  operatingHours: " 11:30~14:00 ",
  corners: [
    { name: "자율배식", price: " 6,500 ", items: ["돈가스", "쌀밥"] },
    { name: "Take-Out", price: "  ", items: ["도시락"] },
  ],
};

describe("weekly menu OCR", () => {
  test("maps tool output to the stored corner shape and preserves explicit closures", () => {
    const { menus } = parseWeeklyMenu(
      {
        days: [
          { date, meals: [lunch, { time: "석식", operatingHours: "", corners: [] }] },
          { date: "2027-01-01", meals: [] },
        ],
      },
      [date, "2027-01-01"],
    );
    expect(menus.get(date)).toEqual([
      {
        time: "중식",
        operatingHours: "11:30~14:00",
        corners: [
          { name: "자율배식", price: "6,500", items: ["돈가스", "쌀밥"] },
          { name: "Take-Out", price: null, items: ["도시락"] },
        ],
      },
      { time: "석식", operatingHours: null, corners: [] },
    ]);
    expect(menus.get("2027-01-01")).toEqual([]);
  });

  test("rejects ambiguous dates and meal times before the mapper can drop duplicates", () => {
    const day = { date, meals: [lunch] };
    expect(() => parseWeeklyMenu({ days: [day, day] }, [date])).toThrow("Duplicate OCR date");
    expect(() => parseWeeklyMenu({ days: [{ date, meals: [lunch, lunch] }] }, [date])).toThrow("Duplicate OCR meal");
  });

  test("rejects invalid corners and names that cannot match a slot", () => {
    const parseLunch = (meal: unknown) => parseWeeklyMenu({ days: [{ date, meals: [meal] }] }, [date]);
    expect(() => parseLunch({ ...lunch, time: "점심" })).toThrow();
    expect(() => parseLunch({ ...lunch, corners: [lunch.corners[0], lunch.corners[0]] })).toThrow(
      "duplicate OCR corner",
    );
    expect(() => parseLunch({ ...lunch, corners: [{ ...lunch.corners[0], items: [123] }] })).toThrow();
  });

  test("a missing image does not become an empty menu", async () => {
    await expect(extractWeeklyMenu(createDguProvider().db, null, [date], [])).rejects.toThrow("No menu image");
  });
});
