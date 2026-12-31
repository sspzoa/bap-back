import { donggukConfig, mealSlot } from "@/providers/shared/dongguk";

export const DGU_CONFIG = donggukConfig({
  id: "dgu",
  name: "경영관 D-Flex",
  webPath: "/dgu/dflex",
  seoTitle: "동국대 경영관 D-Flex 학식",
  description:
    "동국대학교 서울캠퍼스 경영관 디플렉스의 일반식·특식 코너별 점심 메뉴와 저녁 식단, 가격과 운영시간을 확인하세요.",
  schoolName: "동국대학교 경영관",
  keywords: ["D-Flex", "D-Flex 학식", "디플렉스", "경영관", "웰스토리"],
  meals: [mealSlot("lunch", 14, "11:30~14:00"), mealSlot("dinner", 20, "17:00~19:00")],
  schedule: [{ day: 6, hour: 3, minute: 0, refreshType: "all" }],
});

export const DFLEX_BOARD = "https://www.dongguk.edu/article/FOODDFLEX";
