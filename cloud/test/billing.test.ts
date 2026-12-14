import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildCloudApp, sessionCookieName } from '../src/app.js';
import { FOUNDER_NOTE } from '../src/billing.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type DB } from '../src/db/client.js';
import { accessGrants, accounts, ceoEvents, serviceSettings } from '../src/db/schema.js';

const SESSION_COOKIE = sessionCookieName(true);

let dir: string;
let db: DB;
let app: FastifyInstance;

async function start() {
  const config = loadConfig({ DATA_DIR: dir, PUBLIC_URL: 'https://vidalune.example', CEO_EMAILS: 'ceo@example.com' });
  db = openDatabase(config.dbPath);
  app = await buildCloudApp(config, db);
}
async function stop() {
  await app.close();
  db.$client.close();
}
async function signUp(email: string) {
  const res = await app.inject({ method: 'POST', url: '/api/account', payload: { email, password: 'correct-horse' } });
  expect(res.statusCode).toBe(200);
  return `${SESSION_COOKIE}=${res.cookies.find((c) => c.name === SESSION_COOKIE)!.value}`;
}
const accountOf = (email: string) => db.select().from(accounts).where(eq(accounts.email, email)).get()!;
const grantsOf = (email: string) => db.select().from(accessGrants).where(eq(accessGrants.accountId, accountOf(email).id)).all();
const setPaying = (cookie: string, paying: unknown) => app.inject({ method: 'PUT', url: '/api/ceo/billing', headers: { cookie }, payload: { paying } });

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-billing-'));
  await start();
});
afterEach(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('paying for remote access', () => {
  it('is off at first: a new account gets remote access for free, for life', async () => {
    const cookie = await signUp('new@example.com');
    expect((await app.inject({ url: '/api/account', headers: { cookie } })).json().remote).toEqual({ active: true, kind: 'remote', until: null, founder: true });
    const a = accountOf('new@example.com');
    expect(a.plan).toBe('remote');
    expect(a.planUntil).toBeNull();
    expect(a.planNote).toBe(FOUNDER_NOTE);
    expect(grantsOf('new@example.com')).toMatchObject([{ type: 'founder', plan: 'remote', endsAt: null, revokedAt: null }]);
  });

  it('once turned on, new accounts get nothing, and founders keep theirs (also after a restart)', async () => {
    const ceo = await signUp('ceo@example.com');
    await signUp('early@example.com');
    const on = await setPaying(ceo, true);
    expect(on.statusCode).toBe(200);
    expect(on.json()).toEqual({ paying: true, founders: 2 });
    expect(db.select().from(ceoEvents).all().some((e) => e.action === 'billing.on')).toBe(true);

    const late = await signUp('late@example.com');
    expect(accountOf('late@example.com').plan).toBe('free');
    expect((await app.inject({ url: '/api/account', headers: { cookie: late } })).json().remote.founder).toBeUndefined();
    expect(grantsOf('late@example.com')).toEqual([]);

    await stop();
    await start();
    expect((await app.inject({ url: '/api/ceo/billing', headers: { cookie: ceo } })).json()).toEqual({ paying: true, founders: 2 });
    expect(accountOf('early@example.com').plan).toBe('remote');
    await signUp('later@example.com');
    expect(accountOf('later@example.com').plan).toBe('free');

    // Turned off again: new accounts are founders once more; the account from while it was on stays as it is.
    await setPaying(ceo, false);
    await signUp('again@example.com');
    expect(accountOf('again@example.com').plan).toBe('remote');
    expect(accountOf('late@example.com').plan).toBe('free');
  });

  it('only the CEO can see or change it, with a strict body', async () => {
    const someone = await signUp('someone@example.com');
    const ceo = await signUp('ceo@example.com');
    expect((await app.inject({ url: '/api/ceo/billing' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/ceo/billing', headers: { cookie: someone } })).statusCode).toBe(403);
    expect((await setPaying(someone, true)).statusCode).toBe(403);
    for (const bad of ['yes', 1, null]) expect((await setPaying(ceo, bad)).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/ceo/billing', headers: { cookie: ceo }, payload: { paying: true, extra: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/ceo/billing', headers: { cookie: ceo } })).json()).toEqual({ paying: false, founders: 2 });
  });

  it('accounts from before this version become founders once, unless they already have access', async () => {
    // As on vidalune.com before this version: accounts, one with access given by the CEO, and no billing setting yet.
    await signUp('old@example.com');
    await signUp('customer@example.com');
    await signUp('blocked@example.com');
    await stop();
    db = openDatabase(path.join(dir, 'cloud.db'));
    const t = Date.now();
    db.delete(accessGrants).run();
    db.update(accounts).set({ plan: 'free', planUntil: null, planNote: null }).run();
    db.delete(serviceSettings).where(eq(serviceSettings.key, 'billing')).run();
    const customer = accountOf('customer@example.com');
    db.insert(accessGrants).values({ accountId: customer.id, type: 'customer', plan: 'viewer', startsAt: t - 1000, endsAt: t + 86_400_000, grantedBy: 'ceo@example.com', createdAt: t }).run();
    db.update(accounts).set({ plan: 'viewer', planUntil: t + 86_400_000 }).where(eq(accounts.id, customer.id)).run();
    db.update(accounts).set({ suspendedAt: t }).where(eq(accounts.email, 'blocked@example.com')).run();
    db.$client.close();

    await start();
    expect(accountOf('old@example.com').plan).toBe('remote');
    expect(grantsOf('old@example.com')).toMatchObject([{ type: 'founder', grantedBy: 'system' }]);
    expect(accountOf('customer@example.com').plan).toBe('viewer');
    expect(grantsOf('customer@example.com')).toHaveLength(1);
    expect(grantsOf('blocked@example.com')).toEqual([]);

    // Not again: a later restart gives nobody anything.
    db.delete(accessGrants).where(eq(accessGrants.type, 'founder')).run();
    await stop();
    await start();
    expect(grantsOf('old@example.com')).toEqual([]);
  });

  it('says so on the plans of the home page while it is off', async () => {
    const ceo = await signUp('ceo@example.com');
    expect((await app.inject({ url: '/?lang=nl' })).body).toContain('gratis, voor altijd');
    expect((await app.inject({ url: '/?lang=en' })).body).toContain('for free, for life');
    await setPaying(ceo, true);
    expect((await app.inject({ url: '/?lang=en' })).body).not.toContain('for free, for life');
  });
});
