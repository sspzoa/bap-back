import type { MealSlotMeta, SitePresentation } from "@/core/types";
import type { ProviderConfig, ScheduleEntry } from "@/providers/types";

const titles = { breakfast: "조식", lunch: "중식", dinner: "석식" };

export function mealSlot(
  id: keyof typeof titles,
  activeUntilHour: number,
  operatingHours: string | null = null,
): MealSlotMeta {
  return {
    id,
    title: titles[id],
    operatingHours,
    icon: `/icon/${id}.svg`,
    background: `/img/${id}.svg`,
    activeUntilHour,
  };
}

type DonggukSite = Pick<SitePresentation, "id" | "name" | "schoolName" | "keywords" | "meals"> & {
  schedule: ScheduleEntry[];
};

export function donggukConfig({ id, name, schoolName, keywords, meals, schedule }: DonggukSite): ProviderConfig {
  const basePath = `/${id}`;
  const fullName = `동국대학교 ${name}`;
  return {
    id,
    name: fullName,
    basePath,
    dbName: `${id}-bap`,
    collection: "meal_data",
    schedule,
    presentation: {
      id,
      name,
      schoolName,
      basePath,
      description: `${fullName} 식단을 확인해보세요`,
      keywords: ["학식", "동국대", "동국대학교", "서울캠퍼스", ...keywords, "식단", "밥.net"],
      features: { foodSearch: false },
      meals,
    },
  };
}
