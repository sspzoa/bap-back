import type { SitePresentation } from "@/core/types";

/** Resolve configuration defaults before validating web paths or projecting the HTTP and MCP catalogs. */
export function catalogSite(site: SitePresentation) {
  return {
    ...site,
    campus: site.campus ?? site.schoolName,
    webPath: site.webPath ?? site.basePath,
    seoTitle: site.seoTitle ?? site.name,
  };
}
