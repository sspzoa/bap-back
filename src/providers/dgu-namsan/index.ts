import { NAMSAN_CONFIG } from "@/providers/dgu-namsan/config";
import { runNamsanRefresh } from "@/providers/dgu-namsan/service";
import { createCornerProvider } from "@/providers/shared/provider";
import type { MealProvider } from "@/providers/types";

export function createNamsanProvider(): MealProvider {
  return createCornerProvider(NAMSAN_CONFIG, runNamsanRefresh);
}
