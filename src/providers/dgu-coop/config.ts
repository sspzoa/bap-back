import { donggukConfig, mealSlot } from "@/providers/shared/dongguk";
import type { ScheduleEntry } from "@/providers/types";

// The co-op posts one Sunday–Saturday table for the three floors.
const schedule: ScheduleEntry[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day,
  hour: 6,
  minute: 15,
  refreshType: day === 6 ? "all" : "today",
}));

export const COOP = {
  first: donggukConfig({
    id: "dgu-sangnok-1f",
    name: "상록원 1층 솥앤누들",
    webPath: "/dgu/sangnok/1f",
    seoTitle: "동국대 상록원 1층 솥앤누들 학식",
    description:
      "동국대학교 상록원 1층의 솥밥과 면 메뉴를 날짜별로 확인하세요. 메뉴별 가격과 코너별 운영시간을 함께 볼 수 있습니다.",
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 1층", "상록원1층", "솥앤누들", "솥밥", "누들", "분식당"],
    meals: [mealSlot("lunch", 15), mealSlot("dinner", 19)],
    schedule,
  }),
  second: donggukConfig({
    id: "dgu-sangnok-2f",
    name: "상록원 2층 학생식당",
    webPath: "/dgu/sangnok/2f",
    seoTitle: "동국대 상록원 2층 학생식당 메뉴",
    description: "동국대학교 상록원 2층 푸드코트의 일품·양식·뚝배기 등 코너별 학식 메뉴와 가격을 날짜별로 확인하세요.",
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 2층", "상록원2층", "푸드코트", "학생식당"],
    meals: [mealSlot("lunch", 14), mealSlot("dinner", 19)],
    schedule,
  }),
  third: donggukConfig({
    id: "dgu-sangnok-3f",
    name: "상록원 3층 교직원식당",
    webPath: "/dgu/sangnok/3f",
    seoTitle: "동국대 상록원 3층 교직원식당 식단표",
    description:
      "동국대학교 상록원 3층 교직원식당에서 점심과 저녁에 제공하는 집밥 메뉴와 가격을 확인하세요. 한그릇 코너의 한정 메뉴도 함께 안내합니다.",
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 3층", "상록원3층", "교직원식당", "집밥", "한그릇"],
    meals: [mealSlot("lunch", 14), mealSlot("dinner", 19)],
    schedule,
  }),
};

export type CoopSite = keyof typeof COOP;
