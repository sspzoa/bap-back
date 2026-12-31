import type { ProviderConfig, ScheduleEntry } from "@/providers/types";

function scheduleForDay(day: number): ScheduleEntry[] {
  const weekend = day === 0 || day === 6;
  const at = (hour: number, minute = 0, refreshType: ScheduleEntry["refreshType"] = "today"): ScheduleEntry => ({
    day,
    hour,
    minute,
    refreshType,
  });

  return [
    at(3, 0, "all"),
    weekend ? at(7) : at(6, 30),
    at(9),
    weekend ? at(11, 50) : at(12, 40),
    at(15),
    weekend ? at(17, 50) : at(18, 20),
    at(21),
  ];
}

export const KDMHS_CONFIG: ProviderConfig = {
  id: "kdmhs",
  name: "한국디지털미디어고등학교",
  basePath: "/kdmhs",
  dbName: "bap",
  collection: "meal_data",
  presentation: {
    id: "kdmhs",
    name: "디미고 급식",
    schoolName: "한국디지털미디어고등학교",
    basePath: "/kdmhs",
    webPath: "/kdmhs",
    seoTitle: "디미고 급식표",
    description:
      "한국디지털미디어고등학교의 날짜별 아침·점심·저녁 급식 메뉴와 열량을 확인하고, 음식 이름으로 지난 급식 사진을 찾아보세요.",
    keywords: ["급식", "디미고", "한국디지털미디어고등학교", "식단", "밥.net"],
    googleSiteVerification: "Autqjgf5q34Q-Bi4JnRwIuiJW-WzwkCU6Y4wlGU0IVU",
    features: { foodSearch: true },
    meals: [
      {
        id: "breakfast",
        title: "아침",
        operatingHours: null,
        icon: "/icon/breakfast.svg",
        background: "/img/breakfast.svg",
        activeUntilHour: 8,
      },
      {
        id: "lunch",
        title: "점심",
        operatingHours: null,
        icon: "/icon/lunch.svg",
        background: "/img/lunch.svg",
        activeUntilHour: 14,
      },
      {
        id: "dinner",
        title: "저녁",
        operatingHours: null,
        icon: "/icon/dinner.svg",
        background: "/img/dinner.svg",
        activeUntilHour: 20,
      },
    ],
  },
  schedule: [0, 1, 2, 3, 4, 5, 6].flatMap(scheduleForDay),
};

export const KDMHS_WEBSITE = {
  BASE_URL: "https://dimigo-h.goeas.kr",
  TABLE_PATH: "dimigo-h/ad/fm/foodmenu/selectFoodMenuView.do",
} as const;

export const MEAL_TYPES = {
  BREAKFAST: "조식",
  LUNCH: "중식",
  DINNER: "석식",
} as const;
