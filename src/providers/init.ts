import { createDguProvider } from "@/providers/dgu";
import { createHorangProvider } from "@/providers/horang";
import { createKdmhsProvider } from "@/providers/kdmhs";
import { ProviderRegistry } from "@/providers/registry";

export function initializeRegistry(): ProviderRegistry {
  const reg = new ProviderRegistry();
  reg.register(createKdmhsProvider());
  reg.register(createDguProvider());
  reg.register(createHorangProvider());
  return reg;
}
