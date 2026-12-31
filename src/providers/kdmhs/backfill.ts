import type { AnyBulkWriteOperation } from "mongodb";
import { CONFIG } from "@/core/config";
import { MongoDBService } from "@/core/mongodb";
import { KDMHS_CONFIG } from "@/providers/kdmhs/config";
import { FOOD_SEARCH_INDEX, foodSearchKeys } from "@/providers/kdmhs/search";
import type { MealDataDocument } from "@/providers/kdmhs/types";

/** Populate the derived keys only. Never rewrite meals or their timestamps. */
export async function backfillFoodSearch(db: MongoDBService, apply = false) {
  const collection = db.getCollection<MealDataDocument>();
  const missing = { "data.foodSearchV1": null };
  if (!apply) return { pending: await collection.countDocuments(missing), updated: 0 };

  await db.createIndexes([FOOD_SEARCH_INDEX]);
  let updated = 0;
  let writes: AnyBulkWriteOperation<MealDataDocument>[] = [];
  async function flush() {
    if (!writes.length) return;
    const result = await collection.bulkWrite(writes, { ordered: false });
    updated += result.modifiedCount;
    writes = [];
  }

  // A concurrent refresh wins. Re-running also picks up any interrupted batches.
  for await (const { _id, data, updatedAt } of collection.find(missing).batchSize(100)) {
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    writes.push({
      updateOne: {
        filter: { _id, updatedAt, ...missing },
        update: { $set: { "data.foodSearchV1": foodSearchKeys(data) } },
      },
    });
    if (writes.length === 100) await flush();
  }
  await flush();
  return { pending: await collection.countDocuments(missing), updated };
}

if (import.meta.main) {
  const { dbName, collection } = KDMHS_CONFIG;
  const db = new MongoDBService(CONFIG.MONGODB_URI, dbName, collection);
  const apply = process.argv.includes("--apply");
  try {
    await db.connect();
    console.info({ dbName, collection, apply, ...(await backfillFoodSearch(db, apply)) });
  } finally {
    await db.disconnect();
  }
}
