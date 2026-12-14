/* 打开数据库并执行迁移。整个服务端只用一个连接：SQLite 在同一个连接里天然是串行的。 */

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

export type Db = BetterSQLite3Database<typeof schema>;

/** 打开后的库。$client 是底层的 SQLite 连接，关库要用它 */
export type OpenedDb = Db & { $client: Database.Database };

/** 事务里的执行器。查询类的函数收 Executor，事务内外都能用 */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

export function openDatabase(file: string): OpenedDb {
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  // WAL：读写不互相挡，中途断电也不会把库弄坏
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../../drizzle");
  migrate(db, { migrationsFolder });
  return db;
}
