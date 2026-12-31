import type { MealProvider, ProviderConfig } from "@/providers/types";

function inRange(value: number, upperBound: number) {
  return Number.isInteger(value) && value >= 0 && value <= upperBound;
}

function validateConfig({ id, basePath, schedule, presentation }: ProviderConfig) {
  if (
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    basePath !== `/${id}` ||
    presentation.id !== id ||
    presentation.basePath !== basePath
  ) {
    throw new Error(`Inconsistent provider id or basePath: ${id}`);
  }

  const slots = presentation.meals;
  const ids = new Set(slots.map((slot) => slot.id));
  const complete = slots.every(
    (slot) => slot.id && slot.title && slot.icon && slot.background && inRange(slot.activeUntilHour, 24),
  );
  if (!slots.length || ids.size !== slots.length || !complete) throw new Error(`Invalid meal slots: ${id}`);

  const validTimes = schedule.every(
    ({ day, hour, minute }) => inRange(day, 6) && inRange(hour, 23) && inRange(minute, 59),
  );
  if (!validTimes) throw new Error(`Invalid refresh schedule: ${id}`);
}

export class ProviderRegistry {
  private readonly providers = new Map<string, MealProvider>();

  register(provider: MealProvider): void {
    const { id, presentation } = provider.config;
    if (this.providers.has(id)) throw new Error(`Duplicate provider: ${id}`);
    validateConfig(provider.config);
    if (presentation.features.foodSearch !== Boolean(provider.searchFood)) {
      throw new Error(`Inconsistent foodSearch capability: ${id}`);
    }
    this.providers.set(id, provider);
  }

  getProviders(): readonly MealProvider[] {
    return [...this.providers.values()];
  }

  findById(id: string): MealProvider | undefined {
    return this.providers.get(id);
  }

  findByPath(path: string): MealProvider | undefined {
    if (!path.startsWith("/")) return undefined;
    return this.findById(path.split("/", 2)[1]);
  }

  getSubPath(provider: MealProvider, fullPath: string): string {
    if (this.findByPath(fullPath) !== provider) return fullPath;
    return fullPath.slice(provider.config.basePath.length) || "/";
  }
}
