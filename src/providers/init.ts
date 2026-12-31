import { createDguProvider } from "@/providers/dgu";
import { createCoopProviders } from "@/providers/dgu-coop";
import { createNamsanProvider } from "@/providers/dgu-namsan";
import { createKdmhsProvider } from "@/providers/kdmhs";
import { ProviderRegistry } from "@/providers/registry";

export function initializeRegistry(): ProviderRegistry {
  const reg = new ProviderRegistry();
  reg.register(createKdmhsProvider());
  reg.register(createDguProvider());
  for (const provider of createCoopProviders()) reg.register(provider);
  reg.register(createNamsanProvider());
  return reg;
}
