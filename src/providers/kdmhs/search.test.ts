import { describe, expect, test } from "bun:test";
import { findLatestFoodMatch, foodSearchKeys, withFoodSearchKeys } from "@/providers/kdmhs/search";
import type { CafeteriaData, MealDataDocument } from "@/providers/kdmhs/types";

function emptyMeal(image = "") {
  return { regular: [], simple: [], plus: [], image, kcal: 0 };
}

function document(_id: string, data: CafeteriaData): MealDataDocument {
  return {
    _id,
    data,
    createdAt: new Date(_id),
    updatedAt: new Date(_id),
  };
}

describe("findLatestFoodMatch", () => {
  test("searches plus menus and does not require an image", async () => {
    const result = await findLatestFoodMatch(
      [
        document("2026-05-20", {
          breakfast: emptyMeal(),
          lunch: { ...emptyMeal(), plus: ["셀프바 김치전"] },
          dinner: emptyMeal(),
        }),
      ],
      "김치전",
    );

    expect(result).toEqual({
      image: "",
      date: "2026-05-20",
      mealType: "lunch",
      section: "plus",
      menuName: "셀프바 김치전",
    });
  });

  test("matches menu names without depending on spaces", async () => {
    const result = await findLatestFoodMatch(
      [
        document("2026-05-20", {
          breakfast: emptyMeal(),
          lunch: { ...emptyMeal("image-url"), regular: ["콘 크러스트 피자"] },
          dinner: emptyMeal(),
        }),
      ],
      "콘크러스트",
    );

    expect(result?.menuName).toBe("콘 크러스트 피자");
    expect(result?.image).toBe("image-url");
  });

  test("uses the newest document order before meal type order", async () => {
    const result = await findLatestFoodMatch(
      [
        document("2026-05-20", {
          breakfast: emptyMeal(),
          lunch: emptyMeal(),
          dinner: { ...emptyMeal("new"), regular: ["치킨마요"] },
        }),
        document("2026-05-19", {
          breakfast: { ...emptyMeal("old"), regular: ["치킨마요"] },
          lunch: emptyMeal(),
          dinner: emptyMeal(),
        }),
      ],
      "치킨",
    );

    expect(result?.date).toBe("2026-05-20");
    expect(result?.mealType).toBe("dinner");
  });
});

test("stops and closes the archive cursor after the first matching day", async () => {
  let closed = false;
  async function* archive() {
    try {
      yield document("2026-12-30", {
        breakfast: emptyMeal(),
        lunch: { ...emptyMeal(), regular: ["떡국"] },
        dinner: emptyMeal(),
      });
      throw new Error("read past the first match");
    } finally {
      closed = true;
    }
  }
  expect((await findLatestFoodMatch(archive(), "떡국"))?.date).toBe("2026-12-30");
  expect(closed).toBe(true);
});

test("keys cover normalized substrings within one menu and are recomputed after edits", () => {
  const data = {
    breakfast: emptyMeal(),
    lunch: { ...emptyMeal(), simple: ["A B", "AB"] },
    dinner: { ...emptyMeal(), plus: ["콘 피자"] },
  };
  const indexed = withFoodSearchKeys(data);
  expect(indexed.foodSearchV1).toEqual(["a", "b", "ab", "콘", "피", "콘피", "자", "피자"]);
  expect(indexed.foodSearchV1).not.toContain("b콘");
  expect(data).not.toHaveProperty("foodSearchV1");
  indexed.lunch.simple = ["밥"];
  const next = foodSearchKeys(indexed);
  expect(next).toContain("밥");
  expect(next).not.toContain("ab");
});

test("a candidate sharing only the first two characters cannot hide an older full match", async () => {
  const day = (date: string, food: string) =>
    document(date, {
      breakfast: emptyMeal(),
      lunch: { ...emptyMeal(), regular: [food] },
      dinner: emptyMeal(),
    });
  const match = await findLatestFoodMatch(
    [day("2026-12-31", "김치전"), day("2026-12-30", "돈육 김치 찌개")],
    "김치찌개",
  );
  expect(match?.date).toBe("2026-12-30");
});
