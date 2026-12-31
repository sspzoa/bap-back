export interface MealSlotMeta {
  id: string;
  title: string;
  operatingHours: string | null;
  icon: string;
  background: string;
  activeUntilHour: number;
}

export interface SitePresentation {
  id: string;
  name: string;
  schoolName: string;
  /** Cafeterias with the same campus are listed together. Defaults to schoolName if omitted. */
  campus?: string;
  basePath: string;
  /** Public website path. Defaults to the API prefix if omitted. */
  webPath?: string;
  seoTitle?: string;
  description: string;
  keywords: string[];
  googleSiteVerification?: string;
  features: { foodSearch: boolean };
  meals: MealSlotMeta[];
}

export interface PublicMenuGroup {
  id: string;
  label: string | null;
  price: string | null;
  items: string[];
}

export interface PublicMeal {
  id: string;
  title: string;
  operatingHours: string | null;
  kcal: number | null;
  image: string | null;
  groups: PublicMenuGroup[];
}

export interface PublicDayMenu {
  meals: PublicMeal[];
}

export interface PublicFoodSearchResult {
  foodName: string;
  matchedMenu?: string;
  image: string;
  date: string;
  mealType: string;
  section?: "regular" | "plus" | "simple";
}
