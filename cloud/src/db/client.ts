import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as schema from './schema.js';

export type DB = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/**
 * Applies the migrations with foreign keys off. Drizzle runs them in one transaction, and SQLite ignores
 * `PRAGMA foreign_keys=OFF` inside one: a migration that rebuilds a table (drop and rename) would
 * otherwise delete every row that points to it (ON DELETE cascade). Afterwards the keys are checked.
 */
export function migrateKeepingRows(sqlite: Database.Database, db: BetterSQLite3Database<typeof schema>, migrationsFolder: string): void {
  sqlite.pragma('foreign_keys = OFF');
  try {
    migrate(db, { migrationsFolder });
    const broken = sqlite.pragma('foreign_key_check') as { table: string }[];
    if (broken.length) console.warn(`Database: ${broken.length} row(s) point to rows that do not exist (${[...new Set(broken.map((b) => b.table))].join(', ')}).`);
  } finally {
    sqlite.pragma('foreign_keys = ON');
  }
}

export function openDatabase(file: string, migrationsFolder?: string): DB {
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema }) as DB;
  // The folder lives in cloud/drizzle: two levels up from src/db or dist/db, one from the release bundle.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const nested = path.resolve(here, '..', '..', 'drizzle');
  migrateKeepingRows(sqlite, db, migrationsFolder ?? (fs.existsSync(path.join(nested, 'meta', '_journal.json')) ? nested : path.resolve(here, '..', 'drizzle')));
  return db;
}
