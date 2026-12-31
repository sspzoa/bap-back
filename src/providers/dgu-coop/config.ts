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
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 1층", "상록원1층", "솥앤누들", "솥밥", "누들", "분식당"],
    meals: [mealSlot("lunch", 15), mealSlot("dinner", 19)],
    schedule,
  }),
  second: donggukConfig({
    id: "dgu-sangnok-2f",
    name: "상록원 2층 학생식당",
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 2층", "상록원2층", "푸드코트", "학생식당"],
    meals: [mealSlot("lunch", 14), mealSlot("dinner", 19)],
    schedule,
  }),
  third: donggukConfig({
    id: "dgu-sangnok-3f",
    name: "상록원 3층 교직원식당",
    schoolName: "동국대학교 상록원",
    keywords: ["상록원", "상록원 3층", "상록원3층", "교직원식당", "집밥", "한그릇"],
    meals: [mealSlot("lunch", 14), mealSlot("dinner", 19)],
    schedule,
  }),
};

export type CoopSite = keyof typeof COOP;
