import { HORANG_CONFIG } from "@/providers/horang/config";
import { runHorangRefresh } from "@/providers/horang/service";
import { createCornerProvider } from "@/providers/shared/provider";
import type { MealProvider } from "@/providers/types";

export function createHorangProvider(): MealProvider {
  return createCornerProvider(HORANG_CONFIG, runHorangRefresh);
}
