import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';

const shipped = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');

describe('migrations', () => {
  it('rebuilding a table keeps the rows that point to it (0014 rebuilds servers)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-cloud-mig-'));
    try {
      // The migrations up to 0013, as an account service had them before 0014.
      const old = path.join(dir, 'old');
      fs.cpSync(shipped, old, { recursive: true });
      const journalFile = path.join(old, 'meta', '_journal.json');
      const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
      const at = journal.entries.findIndex((e: { tag: string }) => e.tag === '0014_direct_port_8443');
      expect(at).toBeGreaterThan(0);
      journal.entries.splice(at);
      fs.writeFileSync(journalFile, JSON.stringify(journal));

      const file = path.join(dir, 'cloud.db');
      const before = openDatabase(file, old);
      before.$client.exec(`
        INSERT INTO accounts (id, email, password_hash, created_at) VALUES (1, 'a@example.com', 'x', 1);
        INSERT INTO servers (id, secret_hash, account_id, name, version, created_at, last_seen_at) VALUES ('s1', 'x', 1, 'Thuis', '0.19.37', 1, 1);
        INSERT INTO memberships (server_id, user_ref, account_id, created_at) VALUES ('s1', 'u1', 1, 1);
      `);
      before.$client.close();

      const after = openDatabase(file);
      expect(after.$client.prepare('SELECT count(*) AS n FROM servers').get()).toEqual({ n: 1 });
      expect(after.$client.prepare('SELECT count(*) AS n FROM memberships').get()).toEqual({ n: 1 });
      // Foreign keys are on again afterwards.
      expect(after.$client.pragma('foreign_keys', { simple: true })).toBe(1);
      after.$client.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
