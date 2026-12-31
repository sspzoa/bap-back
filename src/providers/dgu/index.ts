import { DGU_CONFIG } from "@/providers/dgu/config";
import { runDguRefresh } from "@/providers/dgu/service";
import { createCornerProvider } from "@/providers/shared/provider";
import type { MealProvider } from "@/providers/types";

export function createDguProvider(): MealProvider {
  return createCornerProvider(DGU_CONFIG, runDguRefresh);
}
