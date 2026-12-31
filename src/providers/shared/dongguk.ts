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
    background: `/img/dgu-${id}.svg`,
    activeUntilHour,
  };
}

type DonggukSite = Pick<
  SitePresentation,
  "id" | "name" | "schoolName" | "webPath" | "seoTitle" | "description" | "keywords" | "meals"
> & {
  schedule: ScheduleEntry[];
};

export function donggukConfig({ schedule, keywords, ...site }: DonggukSite): ProviderConfig {
  const { id, name } = site;
  const basePath = `/${id}`;
  return {
    id,
    name: `동국대학교 ${name}`,
    basePath,
    dbName: `${id}-bap`,
    collection: "meal_data",
    schedule,
    presentation: {
      ...site,
      campus: "동국대학교 서울캠퍼스",
      basePath,
      keywords: ["학식", "동국대", "동국대학교", "서울캠퍼스", ...keywords, "식단", "밥.net"],
      features: { foodSearch: false },
    },
  };
}
