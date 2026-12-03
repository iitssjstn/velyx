import { eq } from 'drizzle-orm';
import type { CloudflareDns } from './cloudflare-dns.js';
import type { DB } from './db/client.js';
import { servers } from './db/schema.js';

/** A server's home name: its id with this after it (<id>-home.<domain>), pointing at its private address. */
export const HOME_SUFFIX = '-home';

/** A linked server that has not reported in for this long, and does not answer, leaves DNS. */
export const SILENT_MS = 24 * 60 * 60_000;
const PROBE_BATCH = 10;

export interface DnsSweep {
  /** Records in the zone after the clean-up. */
  used: number;
  removed: number;
  checkedAt: number;
}

/**
 * Frees the zone's limited record slots. A server's address record goes when the server is gone
 * from the database, no longer linked, or silent for a day and unreachable. Silence on the
 * heartbeat is what counts; the reachability probe only confirms it, because a closed port
 * says nothing about a server that is still running. A returning server gets its record back
 * on its next heartbeat. A home name (<id>-home) follows its server, and also goes when the server
 * no longer reports a home address.
 */
export async function sweepDirectDns(options: {
  db: DB;
  dns: Pick<CloudflareDns, 'listRecords' | 'deleteAddress'>;
  directDomain: string;
  now: () => number;
  probe: (hostname: string, port: number) => Promise<boolean>;
  log?: (message: string) => void;
}): Promise<DnsSweep> {
  const { db, dns, now, probe } = options;
  const suffix = `.${options.directDomain.toLowerCase()}`;
  const { total, direct } = await dns.listRecords();
  const names = [...new Set(direct.map((record) => record.name).filter((name) => name.endsWith(suffix)))];
  let removed = 0;

  const remove = async (name: string, id: string, reason: string, home = false) => {
    try {
      await dns.deleteAddress(name);
    } catch (err) {
      options.log?.(`Could not remove the DNS record of ${id}: ${(err as Error).message}`);
      return;
    }
    removed += direct.filter((record) => record.name === name).length;
    if (home) db.update(servers).set({ homeDnsReady: false }).where(eq(servers.id, id)).run();
    else db.update(servers).set({ directDnsReady: false, directPortOpen: false }).where(eq(servers.id, id)).run();
    options.log?.(`Removed the ${home ? 'home ' : ''}DNS record of ${id} (${reason})`);
  };

  const silent: Array<{ name: string; id: string; port: number; home: boolean }> = [];
  for (const name of names) {
    const label = name.slice(0, -suffix.length);
    const home = label.endsWith(HOME_SUFFIX);
    const id = home ? label.slice(0, -HOME_SUFFIX.length) : label;
    const server = db.select().from(servers).where(eq(servers.id, id)).get();
    if (!server) await remove(name, id, 'unknown server', home);
    else if (server.accountId === null) await remove(name, id, 'not linked', home);
    else if (home && !server.homeAddress) await remove(name, id, 'no home address', home);
    else if (now() - server.lastSeenAt >= SILENT_MS) silent.push({ name, id, port: server.directPort, home });
  }

  for (let i = 0; i < silent.length; i += PROBE_BATCH) {
    const batch = silent.slice(i, i + PROBE_BATCH);
    // A home name points at a private address: the server is asked at its public name instead.
    const answers = await Promise.all(batch.map((server) => probe(server.home ? `${server.id}${suffix}` : server.name, server.port)));
    for (const [index, server] of batch.entries()) {
      const current = db.select().from(servers).where(eq(servers.id, server.id)).get();
      if (!answers[index] && (!current || now() - current.lastSeenAt >= SILENT_MS)) await remove(server.name, server.id, 'silent and unreachable', server.home);
    }
  }

  return { used: total - removed, removed, checkedAt: now() };
}
