import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildCloudApp, isHomeLanAddress, sessionCookieName } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type DB } from '../src/db/client.js';
import { servers } from '../src/db/schema.js';
import { sweepDirectDns } from '../src/direct-dns-cleanup.js';

const SESSION_COOKIE = sessionCookieName(true);

let dir: string;
let db: DB;
let app: FastifyInstance;
afterEach(async () => {
  if (app) await app.close();
  if (db) db.$client.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

interface Record { id: string; type: string; name: string; content: string; proxied: boolean; comment: string }

/** A small stand-in for Cloudflare's DNS API that keeps the records it is given. */
function fakeCloudflare() {
  const records: Record[] = [];
  let next = 1;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/api/server/direct/health')) return new Response(null, { status: 204 });
    if (url.pathname.endsWith('/zones') && !init?.method) return Response.json({ success: true, result: [{ id: 'zone-1', name: 'vidalune.com' }] });
    if (url.pathname.endsWith('/dns_records') && !init?.method) {
      const name = url.searchParams.get('name');
      return Response.json({ success: true, result: records.filter((r) => !name || r.name === name) });
    }
    if (url.pathname.endsWith('/dns_records') && init?.method === 'POST') {
      const record = { id: `record-${next++}`, ...(JSON.parse(String(init.body)) as Omit<Record, 'id'>) };
      records.push(record);
      return Response.json({ success: true, result: record });
    }
    const id = url.pathname.split('/').at(-1);
    const at = records.findIndex((r) => r.id === id);
    if (at >= 0 && init?.method === 'PUT') {
      records[at] = { id: id!, ...(JSON.parse(String(init.body)) as Omit<Record, 'id'>) };
      return Response.json({ success: true, result: records[at] });
    }
    if (at >= 0 && init?.method === 'DELETE') {
      records.splice(at, 1);
      return Response.json({ success: true, result: { id } });
    }
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url.pathname}`);
  };
  return { records, fetchImpl };
}

async function setup(fetchImpl: typeof fetch, issuer?: { issue(hostname: string, csr: string, also?: string[]): Promise<string> }) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-home-'));
  const config = loadConfig({ DATA_DIR: dir, PUBLIC_URL: 'https://vidalune.com', CLOUDFLARE_API_TOKEN: 'test-token', DIRECT_DOMAIN: 'media.vidalune.com' }, { webDir: null, frontendDir: null });
  db = openDatabase(config.dbPath);
  app = await buildCloudApp(config, db, { fetchImpl, directCertificateIssuer: issuer, directCertificateWaitMs: 1000 });
  const { id, secret } = (await app.inject({ method: 'POST', url: '/api/server/register', payload: { name: 'Thuis', version: '0.20.18' } })).json();
  const auth = `Server ${id}:${secret}`;
  const account = await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'owner@example.com', password: 'correct-horse' } });
  const cookie = `${SESSION_COOKIE}=${account.cookies.find((entry) => entry.name === SESSION_COOKIE)!.value}`;
  const code = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: auth } })).json().code;
  expect((await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code } })).statusCode).toBe(200);
  const beat = (extra: object) => app.inject({ method: 'POST', url: '/api/server/heartbeat', headers: { authorization: auth }, remoteAddress: '8.8.8.8', payload: { name: 'Thuis', version: '0.20.18', ...extra } });
  return { id, auth, cookie, beat };
}

describe('the home name', () => {
  it('accepts only a private IPv4 address of a home network', async () => {
    expect(isHomeLanAddress('192.168.1.10')).toBe(true);
    for (const a of ['8.8.8.8', '100.64.0.1', '127.0.0.1', 'fd00::1', '169.254.0.1']) expect(isHomeLanAddress(a)).toBe(false);
    const { fetchImpl } = fakeCloudflare();
    const { beat } = await setup(fetchImpl);
    expect((await beat({ home: { address: '8.8.8.8', port: 32400 } })).statusCode).toBe(400);
    expect((await beat({ home: { address: '100.64.0.1', port: 32400 } })).statusCode).toBe(400);
    expect((await beat({ home: { address: '192.168.1.10', port: 32400, name: 'x' } })).statusCode).toBe(400);
    expect((await beat({ home: { address: '192.168.1.10', port: 0 } })).statusCode).toBe(400);
    expect((await beat({ home: null })).statusCode).toBe(200);
  });

  it('points <id>-home at the home address, follows it, and offers it first once the certificate covers it', async () => {
    const { records, fetchImpl } = fakeCloudflare();
    const { id, cookie, beat } = await setup(fetchImpl);
    const homeName = `${id}-home.media.vidalune.com`;

    const first = (await beat({ home: { address: '192.168.1.10', port: 32400 }, directTlsReady: true })).json();
    expect(first.directAccess.home).toEqual({ hostname: homeName, address: '192.168.1.10', port: 32400, dnsReady: true });
    expect(records.find((r) => r.name === homeName)).toMatchObject({ type: 'A', content: '192.168.1.10', proxied: false, comment: 'Vidalune direct server access' });
    // Not offered while the server's certificate does not cover it.
    expect(first.directAccess.endpoints.some((e: { type: string }) => e.type === 'lan')).toBe(false);

    const ready = (await beat({ home: { address: '192.168.1.10', port: 32400 }, directTlsReady: true, homeTlsReady: true })).json();
    expect(ready.directAccess.endpoints[0]).toEqual({ type: 'lan', address: '192.168.1.10', port: 32400, protocol: 'https', url: `https://${homeName}:32400` });
    const opened = (await app.inject({ method: 'POST', url: `/api/servers/${id}/open`, headers: { cookie } })).json();
    expect(opened.endpoints[0].url).toBe(`https://${homeName}:32400`);

    // A new address: the record follows (one record, updated).
    await beat({ home: { address: '192.168.1.11', port: 32400 }, directTlsReady: true, homeTlsReady: true });
    expect(records.filter((r) => r.name === homeName).map((r) => r.content)).toEqual(['192.168.1.11']);

    // No home address any more: the record goes, and the home endpoint with it.
    const gone = (await beat({ home: null, directTlsReady: true, homeTlsReady: true })).json();
    expect(records.some((r) => r.name === homeName)).toBe(false);
    expect(gone.directAccess.home).toBeNull();
    expect(gone.directAccess.endpoints.some((e: { type: string }) => e.type === 'lan')).toBe(false);
  });

  it('removes the home record when the server deletes itself', async () => {
    const { records, fetchImpl } = fakeCloudflare();
    const { auth, beat } = await setup(fetchImpl);
    await beat({ home: { address: '192.168.1.10', port: 32400 } });
    expect(records.some((r) => r.name.includes('-home.'))).toBe(true);
    await app.inject({ method: 'DELETE', url: '/api/server', headers: { authorization: auth } });
    expect(records).toEqual([]);
  });

  it('puts the home name in the same certificate, and nothing else', async () => {
    const { fetchImpl } = fakeCloudflare();
    const asked: Array<{ hostname: string; also?: string[] }> = [];
    const { id, auth, beat } = await setup(fetchImpl, { issue: async (hostname, _csr, also) => { asked.push({ hostname, also }); return 'chain'; } });
    await beat({ home: { address: '192.168.1.10', port: 32400 } });
    const response = await app.inject({ method: 'POST', url: '/api/server/direct/certificate', headers: { authorization: auth }, payload: { csr: 'csr', keyId: 'b'.repeat(64) } });
    expect(response.json()).toEqual({ hostname: `${id}.media.vidalune.com`, homeHostname: `${id}-home.media.vidalune.com`, certificate: 'chain' });
    expect(asked).toEqual([{ hostname: `${id}.media.vidalune.com`, also: [`${id}-home.media.vidalune.com`] }]);
  });

  it('cleans up home records of gone, unlinked or homeless servers, and counts them', async () => {
    const { records, fetchImpl } = fakeCloudflare();
    const { id, beat } = await setup(fetchImpl);
    await beat({ home: { address: '192.168.1.10', port: 32400 } });
    const comment = 'Vidalune direct server access';
    records.push({ id: 'orphan', type: 'A', name: 'gone-server-home.media.vidalune.com', content: '10.0.0.2', proxied: false, comment });
    records.push({ id: 'other', type: 'A', name: 'www.vidalune.com', content: '203.0.113.1', proxied: true, comment: '' });
    const { CloudflareDns } = await import('../src/cloudflare-dns.js');
    const dns = new CloudflareDns({ token: 't', zoneName: 'vidalune.com', fetchImpl });
    const sweep = () => sweepDirectDns({ db, dns, directDomain: 'media.vidalune.com', now: Date.now, probe: async () => true });

    // The server's own home record stays; the orphan goes; records in use count the home record.
    const first = await sweep();
    expect(records.map((r) => r.name).sort()).toEqual([`${id}-home.media.vidalune.com`, `${id}.media.vidalune.com`, 'www.vidalune.com']);
    expect(first).toMatchObject({ used: 3, removed: 1 });

    // The server no longer has a home address (but its record was left behind): the record goes, its direct one stays.
    db.update(servers).set({ homeAddress: null }).where(eq(servers.id, id)).run();
    await sweep();
    expect(records.map((r) => r.name).sort()).toEqual([`${id}.media.vidalune.com`, 'www.vidalune.com']);
    expect(db.select().from(servers).where(eq(servers.id, id)).get()).toMatchObject({ homeDnsReady: false, directDnsReady: true });
  });
});
