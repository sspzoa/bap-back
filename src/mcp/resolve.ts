import type { PublicMeal, SitePresentation } from "@/core/types";

export type ResolveResult<T> = { ok: true; value: T } | { ok: false; message: string };

export type ResolvableProvider = Pick<
  SitePresentation,
  "id" | "name" | "schoolName" | "campus" | "basePath" | "keywords"
>;

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/^\//, "");
}

function tokens(provider: ResolvableProvider): string[] {
  return [
    provider.id,
    provider.name,
    provider.schoolName,
    provider.campus ?? "",
    provider.basePath,
    ...provider.keywords,
  ]
    .map(normalize)
    .filter(Boolean);
}

/** Build the lookup once for all tools and resources bound to this catalog. */
export function createProviderResolver<T extends ResolvableProvider>(providers: readonly T[]) {
  const byId = new Map(providers.map((provider) => [normalize(provider.id), provider]));
  const catalog = providers.map((provider) => ({ provider, aliases: tokens(provider) }));
  return (query: string): ResolveResult<T> => {
    const needle = normalize(query);
    if (!needle) return { ok: false, message: "provider를 입력해 주세요. bap_list_providers로 목록을 볼 수 있어요." };
    if (!catalog.length) return { ok: false, message: "등록된 프로바이더가 없어요." };

    const provider = byId.get(needle);
    if (provider) return { ok: true, value: provider };

    const exact: T[] = [];
    // A shared school keyword alone must not outweigh a matching building or floor.
    const words = needle.split(/\s+/);
    const specific: T[] = [];
    const partial: T[] = [];
    for (const { provider, aliases } of catalog) {
      if (aliases.includes(needle)) exact.push(provider);
      else if (words.every((word) => aliases.some((alias) => alias.includes(word)))) specific.push(provider);
      else if (aliases.some((alias) => needle.includes(alias))) partial.push(provider);
    }
    const matches = exact.length ? exact : specific.length ? specific : partial;
    if (matches.length === 1) return { ok: true, value: matches[0] };
    if (matches.length > 1)
      return {
        ok: false,
        message: `여러 프로바이더가 맞아요: ${matches.map((provider) => provider.id).join(", ")}. id로 다시 지정해 주세요.`,
      };
    return {
      ok: false,
      message: `프로바이더를 찾지 못했어요: ${query}. 사용 가능: ${providers.map((provider) => provider.id).join(", ")}`,
    };
  };
}

const slotAliases = new Map([
  ["아침", "breakfast"],
  ["조식", "breakfast"],
  ["점심", "lunch"],
  ["중식", "lunch"],
  ["저녁", "dinner"],
  ["석식", "dinner"],
]);

export function resolveMeals(meals: PublicMeal[], query?: string): ResolveResult<PublicMeal[]> {
  if (!query?.trim()) {
    return { ok: true, value: meals };
  }

  const needle = normalize(query);
  const exact = meals.find((meal) => normalize(meal.id) === needle || normalize(meal.title) === needle);
  if (exact) return { ok: true, value: [exact] };
  const alias = slotAliases.get(needle);
  const matched = meals.filter(
    (meal) => normalize(meal.id) === alias || (needle && normalize(meal.title).includes(needle)),
  );

  if (matched.length === 0) {
    const available = meals.map((meal) => meal.id).join(", ") || "(없음)";
    return { ok: false, message: `끼니를 찾지 못했어요: ${query}. 사용 가능: ${available}` };
  }

  return { ok: true, value: matched };
}
