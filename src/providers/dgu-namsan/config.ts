import { donggukConfig, mealSlot } from "@/providers/shared/dongguk";

export const NAMSAN_CONFIG = donggukConfig({
  id: "dgu-namsan",
  name: "남산학사 식당",
  webPath: "/dgu/namsan",
  seoTitle: "동국대 남산학사 식당 식단표",
  description:
    "동국대학교 신공학관에 있는 남산학사 기숙사식당의 조식·중식·석식 메뉴와 가격을 확인하세요. 천원의 아침밥은 운영일에 함께 표시됩니다.",
  schoolName: "동국대학교 남산학사",
  keywords: ["남산학사", "기숙사식당", "신공학관", "웰스토리", "천원의 아침밥"],
  meals: [
    mealSlot("breakfast", 10, "08:20~09:30"),
    mealSlot("lunch", 14, "11:30~14:00"),
    mealSlot("dinner", 19, "17:00~19:00"),
  ],
  schedule: [
    { day: 6, hour: 3, minute: 10, refreshType: "all" },
    // Some weeks are first published on Monday. Recheck before lunch and reuse unchanged images.
    ...[1, 2, 3, 4, 5].map((day) => ({ day, hour: 10, minute: 30, refreshType: "today" as const })),
  ],
});

export const NAMSAN_BOARD = "https://dorm.dongguk.edu/article/food";
