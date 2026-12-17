import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrationsFolder, openDatabase } from '../src/db/client.js';

describe('migrations', () => {
  it('a migration that rebuilds a table keeps the rows that point to it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velyx-rebuild-'));
    try {
      const folder = path.join(dir, 'drizzle');
      fs.cpSync(migrationsFolder(), folder, { recursive: true });
      const journalFile = path.join(folder, 'meta', '_journal.json');
      const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
      const last = journal.entries[journal.entries.length - 1];
      const file = path.join(dir, 'velyx.db');
      const before = openDatabase(file, { migrationsFolder: folder });
      before.$client.exec(`
        CREATE TABLE t_parent (id integer PRIMARY KEY, name text NOT NULL);
        CREATE TABLE t_child (id integer PRIMARY KEY, parent_id integer NOT NULL REFERENCES t_parent(id) ON DELETE cascade);
        INSERT INTO t_parent (id, name) VALUES (1, 'a');
        INSERT INTO t_child (id, parent_id) VALUES (1, 1);
      `);
      before.$client.close();

      // What drizzle-kit writes for a changed column: a new table, copy, drop, rename.
      const tag = '9999_rebuild_parent';
      fs.writeFileSync(
        path.join(folder, `${tag}.sql`),
        [
          'PRAGMA foreign_keys=OFF;',
          'CREATE TABLE `__new_t_parent` (`id` integer PRIMARY KEY, `name` text NOT NULL, `extra` text);',
          'INSERT INTO `__new_t_parent`("id", "name") SELECT "id", "name" FROM `t_parent`;',
          'DROP TABLE `t_parent`;',
          'ALTER TABLE `__new_t_parent` RENAME TO `t_parent`;',
          'PRAGMA foreign_keys=ON;',
        ].join('--> statement-breakpoint\n'),
      );
      journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag });
      fs.writeFileSync(journalFile, JSON.stringify(journal));

      const after = openDatabase(file, { migrationsFolder: folder });
      expect(after.$client.prepare('SELECT count(*) AS n FROM t_child').get()).toEqual({ n: 1 });
      expect(after.$client.pragma('foreign_keys', { simple: true })).toBe(1);
      after.$client.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
