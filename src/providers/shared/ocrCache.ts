import { createHash } from "node:crypto";
import { logger } from "@/core/logger";
import type { MongoDBService } from "@/core/mongodb";
import { type OcrResult, parseWeeklyMenu, type WeeklyMeals } from "@/providers/shared/ocrSchema";
import type { MenuImage } from "@/providers/shared/scrape";

interface OcrRequest {
  image: MenuImage;
  dates: readonly string[];
  prompt: string;
  model: string;
  schema: object;
  includeBreakfast?: boolean;
}

interface CacheEntry {
  _id: string;
  data: OcrResult;
  createdAt: Date;
}

function collection(db: MongoDBService) {
  return db.getDb().collection<CacheEntry>("weekly_ocr_cache");
}

export async function ensureOcrCacheIndex(db: MongoDBService): Promise<void> {
  await collection(db).createIndex({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });
}

function fingerprint({ image, dates, model, prompt, schema }: OcrRequest): string {
  const parameters = JSON.stringify({ version: 1, dates, model, prompt, schema, mediaType: image.mediaType });
  return createHash("sha256").update(parameters).update(image.bytes).digest("hex");
}

async function readOrExtract(
  db: MongoDBService,
  key: string,
  { dates, includeBreakfast }: OcrRequest,
  extract: () => Promise<unknown>,
): Promise<WeeklyMeals> {
  const cache = collection(db);
  const entry = await cache.findOne({ _id: key });
  if (entry) {
    try {
      return parseWeeklyMenu(entry.data, dates, includeBreakfast).menus;
    } catch {
      logger.warn(`Invalid cached OCR for ${dates[0]}, reading the image again`);
    }
  }

  // Persist validated tool output only. A failed write of the daily menus can reuse it on retry.
  const { data, menus } = parseWeeklyMenu(await extract(), dates, includeBreakfast);
  await cache.replaceOne({ _id: key }, { data, createdAt: new Date() }, { upsert: true });
  return menus;
}

const pending = new WeakMap<MongoDBService, Map<string, Promise<WeeklyMeals>>>();

/** Concurrent refreshes of the same provider share the entire cache lookup and OCR request. */
export async function cachedWeeklyMenu(db: MongoDBService, request: OcrRequest, extract: () => Promise<unknown>) {
  const key = fingerprint(request);
  let reads = pending.get(db);
  if (!reads) {
    reads = new Map();
    pending.set(db, reads);
  }

  const running = reads.get(key);
  if (running) return running;
  const result = readOrExtract(db, key, request, extract);
  reads.set(key, result);
  try {
    return await result;
  } finally {
    reads.delete(key);
  }
}
