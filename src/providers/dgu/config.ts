import { donggukConfig, mealSlot } from "@/providers/shared/dongguk";

export const DGU_CONFIG = donggukConfig({
  id: "dgu",
  name: "경영관 D-Flex",
  schoolName: "동국대학교 경영관",
  keywords: ["D-Flex", "D-Flex 학식", "디플렉스", "경영관", "웰스토리"],
  meals: [mealSlot("lunch", 14, "11:30~14:00"), mealSlot("dinner", 20, "17:00~19:00")],
  schedule: [{ day: 6, hour: 3, minute: 0, refreshType: "all" }],
});

export const DFLEX_BOARD = "https://www.dongguk.edu/article/FOODDFLEX";
