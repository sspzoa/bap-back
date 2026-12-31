import { type Collection, type Db, type IndexDescription, MongoClient } from "mongodb";
import { logger } from "@/core/logger";
import { isValidDate } from "@/utils/date";

export interface MealDocument<TData = unknown> {
  _id: string;
  data: TData;
  createdAt: Date;
  updatedAt: Date;
}

export class MongoDBService {
  private client: MongoClient | null = null;
  private db: Db | null = null;

  constructor(
    private readonly mongoUri: string,
    private readonly dbName: string,
    private readonly collectionName: string,
  ) {}

  async connect(): Promise<void> {
    if (this.client && this.db) {
      return;
    }

    try {
      logger.info(`Connecting to MongoDB: ${this.dbName}`);
      const local = /^mongodb:\/\/(?:[^@/]+@)?(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/?]|$)/i.test(this.mongoUri);
      this.client = new MongoClient(this.mongoUri, local ? {} : { tls: true });

      await this.client.connect();
      this.db = this.client.db(this.dbName);

      logger.info(`Connected to MongoDB: ${this.dbName}`);
    } catch (error) {
      logger.error(`MongoDB connection failed: ${this.dbName}`, error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.db = null;
      logger.info(`MongoDB disconnected: ${this.dbName}`);
    }
  }

  getDb(): Db {
    if (!this.db) throw new Error(`Database not connected: ${this.dbName}`);
    return this.db;
  }

  getCollection<TDoc extends MealDocument = MealDocument>(): Collection<TDoc> {
    return this.getDb().collection<TDoc>(this.collectionName);
  }

  async createIndexes(indexes: IndexDescription[]): Promise<void> {
    const collection = this.getCollection();
    if (indexes.length > 0) {
      await collection.createIndexes(indexes);
    }
  }

  async saveMealData<T>(date: string, data: T): Promise<void> {
    await this.saveMeals(new Map([[date, data]]));
  }

  /** One round trip per batch. Each date is an atomic upsert, even during concurrent backfills. */
  async saveMeals<T>(entries: ReadonlyMap<string, T>, { onlyMissing = false } = {}): Promise<number> {
    if (entries.size === 0) return 0;

    const now = new Date();
    const writes = Array.from(entries, ([_id, data]) => {
      if (!isValidDate(_id)) throw new Error(`Invalid meal date: ${_id}`);
      // $literal keeps menu text beginning with "$" from becoming a field expression.
      const literal = { $literal: data };
      const update = onlyMissing
        ? { $setOnInsert: { data, createdAt: now, updatedAt: now } }
        : [
            {
              $set: {
                data: literal,
                createdAt: { $ifNull: ["$createdAt", now] },
                updatedAt: { $cond: [{ $eq: ["$data", literal] }, { $ifNull: ["$updatedAt", now] }, now] },
              },
            },
          ];
      return { updateOne: { filter: { _id }, update, upsert: true } };
    });

    const result = await this.getCollection().bulkWrite(writes, { ordered: false });
    const changed = result.upsertedCount + result.modifiedCount;
    logger.info(`Saved ${changed}/${entries.size} meal days [${this.dbName}]`);
    return changed;
  }

  async getStoredDates(dates: readonly string[]): Promise<Set<string>> {
    const keys = await this.getCollection().distinct("_id", { _id: { $in: dates } });
    return new Set(keys);
  }

  async getMealsByDates<T>(dates: readonly string[]): Promise<Map<string, T>> {
    if (!dates.length) return new Map();
    const rows = await this.getCollection<MealDocument<T>>()
      .find({ _id: { $in: dates } }, { projection: { _id: 1, data: 1 } })
      .toArray();
    return new Map(rows.map(({ _id, data }) => [_id, data]));
  }

  async getMealData<TData>(date: string): Promise<TData | null> {
    const collection = this.getCollection();
    const document = await collection.findOne<{ data: TData }>({ _id: date }, { projection: { _id: 0, data: 1 } });
    return document?.data ?? null;
  }

  async getMealDateRange() {
    const collection = this.getCollection();
    const boundary = (direction: 1 | -1) =>
      collection.findOne<{ _id: string }>(
        {},
        {
          sort: { _id: direction },
          projection: { _id: 1 },
        },
      );
    const [first, last] = await Promise.all([boundary(1), boundary(-1)]);
    return first && last ? { first: first._id, last: last._id } : null;
  }

  async getStats(): Promise<{ totalMealData: number; lastUpdated: Date | null }> {
    const collection = this.getCollection();
    const [totalMealData, lastDocument] = await Promise.all([
      collection.countDocuments({}, { hint: "_id_" }),
      collection.findOne({}, { sort: { updatedAt: -1 }, projection: { _id: 0, updatedAt: 1 } }),
    ]);

    return {
      totalMealData,
      lastUpdated: lastDocument?.updatedAt || null,
    };
  }
}
