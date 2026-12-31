import { catalogSite } from "@/core/catalog";
import type { MealProvider, ProviderConfig } from "@/providers/types";

// These first segments belong to Next.js, static assets or other web routes.
const reservedWebRoots = new Set([
  "_next",
  "_vercel",
  "ads",
  "c",
  "docs",
  "icon",
  "icons",
  "img",
  "opengraph-image",
  "twitter-image",
]);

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

  const site = catalogSite(presentation);
  const { webPath } = site;
  if (!/^(?:\/[a-zA-Z0-9_-]+)+$/.test(webPath) || reservedWebRoots.has(webPath.split("/", 2)[1].toLowerCase())) {
    throw new Error(`Invalid webPath: ${webPath}`);
  }
  for (const field of ["name", "schoolName", "seoTitle", "campus"] as const) {
    if (!site[field].trim()) throw new Error(`Invalid ${field}: ${id}`);
  }

  const slots = presentation.meals;
  const ids = new Set(slots.map((slot) => slot.id));
  const complete = slots.every(
    (slot) =>
      slot.id.trim() &&
      slot.title.trim() &&
      slot.icon.trim() &&
      slot.background.trim() &&
      inRange(slot.activeUntilHour, 24),
  );
  if (!slots.length || ids.size !== slots.length || !complete) throw new Error(`Invalid meal slots: ${id}`);

  const validTimes = schedule.every(
    ({ day, hour, minute }) => inRange(day, 6) && inRange(hour, 23) && inRange(minute, 59),
  );
  if (!validTimes) throw new Error(`Invalid refresh schedule: ${id}`);
  return webPath;
}

export class ProviderRegistry {
  private readonly providers = new Map<string, MealProvider>();
  private readonly webPaths = new Set<string>();

  register(provider: MealProvider): void {
    const { id, presentation } = provider.config;
    if (this.providers.has(id)) throw new Error(`Duplicate provider: ${id}`);
    const webPath = validateConfig(provider.config);
    if (presentation.features.foodSearch !== Boolean(provider.searchFood)) {
      throw new Error(`Inconsistent foodSearch capability: ${id}`);
    }
    if (this.webPaths.has(webPath)) throw new Error(`Duplicate webPath: ${webPath}`);
    this.webPaths.add(webPath);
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
