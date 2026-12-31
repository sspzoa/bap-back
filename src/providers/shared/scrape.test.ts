import { describe, expect, test } from "bun:test";
import { enumerateWeekdays, fetchImage } from "./scrape";

describe("enumerateWeekdays", () => {
  test("includes both endpoints across a year boundary", () => {
    expect(enumerateWeekdays("2026-12-28", "2027-01-01")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  test("includes one column for a single-day post", () => {
    expect(enumerateWeekdays("2026-08-21", "2026-08-21")).toEqual(["2026-08-21"]);
  });
});

describe("fetchImage", () => {
  test("rejects error pages before OCR", async () => {
    await expect(fetchImage("data:text/html,invalid")).rejects.toThrow("invalid weekly menu image");
  });

  test.each([
    ["image/jpeg", "ffd8ffe0"],
    ["image/gif", "474946383961"],
    ["image/png", "89504e470d0a1a0a"],
    ["image/webp", "524946460000000057454250"],
  ] as const)("detects %s from image bytes", async (mediaType, hex) => {
    const bytes = Buffer.from(hex, "hex");
    expect(await fetchImage(`data:application/octet-stream;base64,${bytes.toString("base64")}`)).toEqual({
      bytes,
      mediaType,
    });
  });
});
