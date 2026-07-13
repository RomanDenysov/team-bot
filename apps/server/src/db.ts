import {
  createDb,
  createEntityStore,
  createIndexing,
  createRetrieval,
  createStore,
} from "@repo/db";
import { getEmbedding } from "./embedding";
import { env } from "./env";

export const db = env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
export const store = db ? createStore(db) : null;
export const indexing = db ? createIndexing(db, getEmbedding()) : null;
export const retrieval = db ? createRetrieval(db) : null;
export const entities = db ? createEntityStore(db) : null;
