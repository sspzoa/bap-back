import { expect, test } from "bun:test";
import { catalogSite } from "@/core/catalog";
import { createApp } from "@/http/app";
import { createProviderResolver } from "@/mcp/resolve";
import { initializeRegistry } from "@/providers/init";

const registry = initializeRegistry();
const catalog = registry.getProviders().map(({ config }) => catalogSite(config.presentation));

test("the public catalog serves Dimigo and Dongguk Seoul only, with separate data per canteen", async () => {
  const app = createApp({ registry, mcpHandler: { fetch: () => new Response() } });
  const request = (path: string) => app.handle(new Request(`http://localhost${path}`));
  const { providers } = await (await request("/")).json();
  expect(providers).toEqual(catalog);
  expect(catalog.map(({ id, schoolName }) => [id, schoolName])).toEqual([
    ["kdmhs", "한국디지털미디어고등학교"],
    ["dgu", "동국대학교 경영관"],
    ["dgu-sangnok-1f", "동국대학교 상록원"],
    ["dgu-sangnok-2f", "동국대학교 상록원"],
    ["dgu-sangnok-3f", "동국대학교 상록원"],
    ["dgu-namsan", "동국대학교 남산학사"],
  ]);
  expect(catalog.map(({ basePath, webPath }) => [basePath, webPath])).toEqual([
    ["/kdmhs", "/kdmhs"],
    ["/dgu", "/dgu/dflex"],
    ["/dgu-sangnok-1f", "/dgu/sangnok/1f"],
    ["/dgu-sangnok-2f", "/dgu/sangnok/2f"],
    ["/dgu-sangnok-3f", "/dgu/sangnok/3f"],
    ["/dgu-namsan", "/dgu/namsan"],
  ]);
  expect(catalog[0].campus).toBe("한국디지털미디어고등학교");
  expect(catalog.filter((site) => site.campus === "동국대학교 서울캠퍼스").map(({ id }) => id)).toEqual(
    catalog.map(({ id }) => id).filter((id) => id !== "kdmhs"),
  );
  for (const { id, meals } of catalog) {
    const art = id === "kdmhs" ? "" : "dgu-";
    expect(meals.map(({ background }) => background)).toEqual(meals.map((slot) => `/img/${art}${slot.id}.svg`));
  }
  expect(catalog.every((site) => site.seoTitle && site.description)).toBe(true);
  expect(new Set(catalog.map((site) => site.seoTitle)).size).toBe(catalog.length);
  expect(new Set(catalog.map((site) => site.description)).size).toBe(catalog.length);
  expect(new Set(registry.getProviders().map(({ config }) => config.dbName)).size).toBe(catalog.length);
  expect(registry.findById("dgu")?.config).toMatchObject({
    dbName: "dgu-bap",
    presentation: { name: "경영관 D-Flex", basePath: "/dgu" },
  });
  expect((await request("/horang/2026-12-31")).status).toBe(404);
});

test("MCP distinguishes floors and dorms while school and building queries stay ambiguous", () => {
  const resolve = createProviderResolver(catalog);
  for (const [query, id] of [
    ["동국대 경영관", "dgu"],
    ["D-Flex 학식", "dgu"],
    ["동국대 디플렉스", "dgu"],
    ["동국대 남산학사", "dgu-namsan"],
    ["동국대 상록원 1층", "dgu-sangnok-1f"],
    ["솥앤누들", "dgu-sangnok-1f"],
    ["상록원2층", "dgu-sangnok-2f"],
    ["동국대학교 교직원식당", "dgu-sangnok-3f"],
  ]) {
    expect(resolve(query)).toMatchObject({ ok: true, value: { id } });
  }
  for (const query of ["동국대", "동국대학교", "동국대학교 서울캠퍼스", "상록원", "호랑에듀"])
    expect(resolve(query).ok).toBe(false);
});
