import { COOP, type CoopSite } from "@/providers/dgu-coop/config";
import { createCoopRefresh } from "@/providers/dgu-coop/service";
import { createCornerProvider } from "@/providers/shared/provider";

export function createCoopProviders() {
  const refresh = createCoopRefresh();
  return (Object.keys(COOP) as CoopSite[]).map((site) =>
    createCornerProvider(COOP[site], (db, type) => refresh(site, db, type), { useOcr: false }),
  );
}
