import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildCloudApp, ONLINE_WINDOW, sessionCookieName } from '../src/app.js';

/** Over https the session cookie carries the __Host- prefix. */
const SESSION_COOKIE = sessionCookieName(true);
import { loadConfig } from '../src/config.js';
import { openDatabase, type DB } from '../src/db/client.js';
import { accountSessions, accounts, ceoEvents, linkCodes, servers } from '../src/db/schema.js';
import { newLinkCode, normalizeLinkCode } from '../src/crypto.js';
import { payingOn } from './paying.js';
const APP_RELEASE = (JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

let dir: string;
let db: DB;
let app: FastifyInstance;
let clock: number;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-cloud-'));
  const config = loadConfig({ DATA_DIR: dir, PUBLIC_URL: 'https://vidalune.example', ADMIN_EMAILS: 'Boss@Example.com, other@example.com' }, { webDir: null, frontendDir: null });
  db = openDatabase(config.dbPath);
  payingOn(db);
  clock = Date.now();
  app = await buildCloudApp(config, db, { now: () => clock });
});
afterEach(async () => {
  await app.close();
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const cookieOf = (res: { cookies: Array<{ name: string; value: string }> }) => `${SESSION_COOKIE}=${res.cookies.find((c) => c.name === SESSION_COOKIE)!.value}`;
async function signUp(email = 'justin@example.com', password = 'correct-horse') {
  const res = await app.inject({ method: 'POST', url: '/api/account', payload: { email, password } });
  expect(res.statusCode).toBe(200);
  return cookieOf(res);
}
async function register(name = 'Thuis') {
  const res = await app.inject({ method: 'POST', url: '/api/server/register', payload: { name, version: '0.10.1', url: null } });
  expect(res.statusCode).toBe(200);
  const { id, secret } = res.json();
  return { id, auth: `Server ${id}:${secret}` };
}

describe('link codes', () => {
  it('are easy to read and accept what people type', () => {
    const code = newLinkCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizeLinkCode(code.toLowerCase().replace('-', ' '))).toBe(code);
    expect(normalizeLinkCode('abc')).toBe('');
  });
});

describe('accounts', () => {
  it('signs up, signs in and out; passwords and tokens are stored as hashes only', async () => {
    const cookie = await signUp('Justin@Example.com');
    // Over https only vidalune.com itself can set this cookie (__Host-: Secure, Path=/, no Domain).
    expect(cookie.startsWith('__Host-vl_session=')).toBe(true);
    expect((await app.inject({ url: '/api/account', headers: { cookie } })).json()).toEqual({ email: 'justin@example.com', emailVerified: false, mail: false, remote: { active: false, kind: null, until: null }, appUrl: null });
    const stored = db.select().from(accounts).get()!;
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    expect(db.select().from(accountSessions).get()!.tokenHash).not.toBe(cookie.split('=')[1]);

    expect((await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'justin@example.com', password: 'another-one' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'justin@example.com', password: 'wrong-password' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'nobody@example.com', password: 'wrong-password' } })).statusCode).toBe(401);
    const again = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'justin@example.com', password: 'correct-horse' } });
    expect(again.statusCode).toBe(200);

    await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } });
    expect((await app.inject({ url: '/api/account', headers: { cookie } })).statusCode).toBe(401);
  });

  it('gives the app a token instead of a cookie, which works until signing out', async () => {
    await signUp();
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'justin@example.com', password: 'correct-horse', client: 'app' } });
    expect(res.cookies).toEqual([]);
    const { token } = res.json();
    expect(token).toMatch(/^[\w-]{40,}$/);
    const authorization = `Bearer ${token}`;
    expect((await app.inject({ url: '/api/servers', headers: { authorization } })).json()).toEqual([]);
    // Still signed in after five months; a browser session would have ended.
    clock += 150 * 86_400_000;
    expect((await app.inject({ url: '/api/account', headers: { authorization } })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/logout', headers: { authorization } });
    expect((await app.inject({ url: '/api/account', headers: { authorization } })).statusCode).toBe(401);
    // Creating an account from the app signs in the same way.
    const made = await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'app@example.com', password: 'correct-horse', client: 'app' } });
    expect(made.json()).toMatchObject({ email: 'app@example.com', token: expect.any(String) });
  });

  it('validates input and refuses requests from other sites', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'not-an-address', password: 'correct-horse' } })).json().error).toMatch(/valid email/);
    expect((await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'a@example.com', password: 'short' } })).statusCode).toBe(400);
    const cross = await app.inject({ method: 'POST', url: '/api/account', headers: { origin: 'https://evil.example' }, payload: { email: 'a@example.com', password: 'correct-horse' } });
    expect(cross.statusCode).toBe(403);
    // A relay address is someone's server, not this service.
    const relayed = await app.inject({ method: 'POST', url: '/api/account', headers: { origin: 'https://k7f3q9ma.vidalune.example' }, payload: { email: 'a@example.com', password: 'correct-horse' } });
    expect(relayed.statusCode).toBe(403);
    // app. and www. serve the same pages.
    for (const origin of ['https://vidalune.example', 'https://app.vidalune.example', 'https://www.vidalune.example']) {
      const res = await app.inject({ method: 'POST', url: '/api/login', headers: { origin }, payload: { email: 'nobody@example.com', password: 'wrong-password' } });
      expect(res.statusCode, origin).toBe(401);
    }
    const form = await app.inject({ method: 'POST', url: '/api/login', headers: { 'content-type': 'text/plain' }, payload: 'email=a@example.com' });
    expect(form.statusCode).toBe(415);
  });

  it('slows down guessing', async () => {
    await signUp();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'justin@example.com', password: `wrong-${i}-password` } })).statusCode);
    expect(codes).toContain(429);
  });

  it('deletes an account after the password, unlinking its servers', async () => {
    const cookie = await signUp();
    const s = await register();
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code } });
    db.update(servers).set({ publicIp: '203.0.113.7', localEndpoints: '[{"address":"192.168.1.5","port":32400}]' }).run();
    db.insert(ceoEvents).values([
      { at: 1, actor: 'boss@example.com', action: 'access.granted', target: 'justin@example.com', detail: JSON.stringify({ email: 'justin@example.com' }) },
      { at: 2, actor: 'boss@example.com', action: 'note', target: 'Justin <justin@example.com>', detail: null },
    ]).run();
    expect((await app.inject({ method: 'DELETE', url: '/api/account', headers: { cookie }, payload: { password: 'wrong-password' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: '/api/account', headers: { cookie }, payload: { password: 'correct-horse' } })).statusCode).toBe(200);
    expect(db.select().from(accounts).all()).toEqual([]);
    expect(db.select().from(servers).get()!.accountId).toBeNull();
    // Nothing personal left behind: no address in the CEO's log, no addresses of the servers.
    expect(db.select().from(servers).get()).toMatchObject({ publicIp: null, localEndpoints: '[]' });
    const events = db.select().from(ceoEvents).all();
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(`${e.target} ${e.detail}`).not.toContain('justin@example.com');
    expect((await app.inject({ method: 'POST', url: '/api/server/heartbeat', headers: { authorization: s.auth }, payload: { name: 'Thuis', version: '0.10.1' } })).json()).toMatchObject({ linked: false, account: null, release: { version: APP_RELEASE, url: expect.stringMatching(/\/install$/) } });
  });
});

describe('linking a server', () => {
  it('links a few servers per account, so one account cannot fill the shared DNS zone', async () => {
    const cookie = await signUp();
    const link = async () => {
      const s = await register();
      const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
      return app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code } });
    };
    for (let i = 0; i < 5; i++) expect((await link()).statusCode).toBe(200);
    const sixth = await link();
    expect(sixth.statusCode).toBe(409);
    expect(sixth.json().error).toMatch(/at most 5 servers/);
  });

  it('links with the code the server shows, once, within ten minutes', async () => {
    const cookie = await signUp();
    const s = await register();
    const heartbeat = () => app.inject({ method: 'POST', url: '/api/server/heartbeat', headers: { authorization: s.auth }, payload: { name: 'Thuis', version: '0.10.1', url: 'https://media.example.com' } });
    expect((await heartbeat()).json()).toMatchObject({ linked: false, account: null });

    const issued = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    expect(issued).toMatchObject({ code: expect.any(String), linkUrl: 'https://vidalune.example/link' });
    expect(db.select().from(linkCodes).get()!.codeHash).not.toBe(issued.code);

    const linked = await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code: issued.code.toLowerCase() } });
    expect(linked.json()).toMatchObject({ id: s.id, name: 'Thuis', online: true });
    const heartbeatStatus = (await heartbeat()).json();
    expect(heartbeatStatus).toMatchObject({ linked: true, account: 'justin@example.com', relay: { enabled: false, url: null, connected: false } });
    expect(heartbeatStatus.directAccess).toHaveProperty('publicIp');
    const listedServers = (await app.inject({ url: '/api/servers', headers: { cookie } })).json();
    expect(listedServers).toMatchObject([{ id: s.id, name: 'Thuis', version: '0.10.1', url: 'https://media.example.com', online: true }]);
    expect(listedServers[0].directAccess).not.toHaveProperty('publicIp');
    // Used up.
    expect((await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code: issued.code } })).statusCode).toBe(400);

    // Expired codes do not work.
    const other = await signUp('someone@example.com');
    const late = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    clock += 11 * 60_000;
    expect((await app.inject({ method: 'POST', url: '/api/link', headers: { cookie: other }, payload: { code: late.code } })).statusCode).toBe(400);
  });

  it('shows a server that stopped reporting as offline, and lets the owner unlink it', async () => {
    const cookie = await signUp();
    const s = await register();
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code } });
    clock += ONLINE_WINDOW + 1;
    expect((await app.inject({ url: '/api/servers', headers: { cookie } })).json()[0].online).toBe(false);
    // Someone else cannot unlink it.
    const other = await signUp('someone@example.com');
    expect((await app.inject({ method: 'DELETE', url: `/api/servers/${s.id}`, headers: { cookie: other } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/servers/${s.id}`, headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/servers', headers: { cookie } })).json()).toEqual([]);
  });

  it('only answers a server that proves who it is, and forgets it on request', async () => {
    const s = await register();
    const [id] = s.auth.slice('Server '.length).split(':');
    for (const authorization of [`Server ${id}:${'x'.repeat(43)}`, 'Bearer nonsense', `Server nobody:${'y'.repeat(43)}`]) {
      expect((await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization } })).statusCode).toBe(401);
    }
    expect((await app.inject({ method: 'POST', url: '/api/server/register', payload: { name: 'Thuis', version: '1', url: 'javascript:alert(1)' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/server', headers: { authorization: s.auth } })).statusCode).toBe(200);
    expect(db.select().from(servers).all()).toEqual([]);
  });

  it('forgets expired sessions and codes, and servers never linked that went quiet', async () => {
    await signUp();
    const s = await register();
    await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } });
    clock += 31 * 86_400_000;
    app.prune();
    expect(db.select().from(accountSessions).all()).toEqual([]);
    expect(db.select().from(linkCodes).all()).toEqual([]);
    expect(db.select().from(servers).all()).toEqual([]);
  });
});

describe('remote access and the admin page (the Control Center)', () => {
  it('only administrators and the CEO (ADMIN_EMAILS, CEO_EMAILS) see accounts and give remote access', async () => {
    const user = await signUp('justin@example.com');
    const boss = await signUp('boss@example.com');
    expect((await app.inject({ url: '/api/account', headers: { cookie: boss } })).json()).toEqual({ email: 'boss@example.com', emailVerified: false, mail: false, remote: { active: true, kind: 'remote', until: null }, appUrl: null, admin: true, ceo: true, version: JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version });
    // Only the CEO sees which version of vidalune.com runs.
    expect((await app.inject({ url: '/api/account', headers: { cookie: user } })).json()).not.toHaveProperty('version');
    expect((await app.inject({ url: '/api/ceo/customers', headers: { cookie: user } })).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/ceo/customers' })).statusCode).toBe(401);
    const id = db.select().from(accounts).where(eq(accounts.email, 'justin@example.com')).get()!.id;
    expect((await app.inject({ method: 'POST', url: '/api/ceo/access', headers: { cookie: user }, payload: { accountId: id, type: 'customer' } })).statusCode).toBe(403);

    const list = (await app.inject({ url: '/api/ceo/customers?q=JUSTIN', headers: { cookie: boss } })).json();
    expect(list.customers.map((a: { email: string }) => a.email)).toEqual(['justin@example.com']);

    // Until a date: active until then, and gone after it.
    const give = (payload: object) => app.inject({ method: 'POST', url: '/api/ceo/access', headers: { cookie: boss }, payload: { accountId: id, type: 'customer', plan: 'remote', ...payload } });
    expect((await give({ until: clock - 1 })).statusCode).toBe(400);
    const given = await give({ until: clock + 20 * 86_400_000, note: 'paid by bank transfer' });
    expect(given.json()).toMatchObject({ plan: 'remote', endsAt: clock + 20 * 86_400_000, note: 'paid by bank transfer', grantedBy: 'boss@example.com' });
    expect(db.select().from(accounts).where(eq(accounts.id, id)).get()).toMatchObject({ plan: 'remote', planChangedAt: clock });
    expect((await app.inject({ url: '/api/account', headers: { cookie: user } })).json().remote).toEqual({ active: true, kind: 'remote', until: clock + 20 * 86_400_000 });
    expect((await app.inject({ url: '/api/ceo/customers?type=customer', headers: { cookie: boss } })).json().customers).toHaveLength(1);
    clock += 21 * 86_400_000;
    expect((await app.inject({ url: '/api/account', headers: { cookie: user } })).json().remote.active).toBe(false);

    // Given again and taken back.
    const again = (await give({ until: null })).json();
    expect((await app.inject({ url: '/api/account', headers: { cookie: user } })).json().remote.active).toBe(true);
    expect((await app.inject({ method: 'DELETE', url: `/api/ceo/access/${again.id}`, headers: { cookie: boss } })).statusCode).toBe(200);
    expect(db.select().from(accounts).where(eq(accounts.id, id)).get()).toMatchObject({ plan: 'free', planUntil: null });
    expect((await app.inject({ method: 'DELETE', url: '/api/ceo/access/9999', headers: { cookie: boss } })).statusCode).toBe(404);
    expect((await give({ type: 'gold' })).statusCode).toBe(400);
  });

  it('keeps the relay off for servers whose owner has no remote access', async () => {
    const cookie = await signUp('justin@example.com');
    const s = await register();
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie }, payload: { code } });
    const off = await app.inject({ method: 'POST', url: '/api/server/relay', headers: { authorization: s.auth }, payload: { enabled: true } });
    expect(off.statusCode).toBe(402);
    expect(off.json().error).toMatch(/subscription/);
    const beat = await app.inject({ method: 'POST', url: '/api/server/heartbeat', headers: { authorization: s.auth }, payload: { name: 'Thuis', version: '0.10.6' } });
    expect(beat.json().relay).toMatchObject({ enabled: false, allowed: false });
  });

  it('gives a viewer remote access for themselves, on servers whose owner has none', async () => {
    const owner = await signUp('justin@example.com');
    const boss = await signUp('boss@example.com');
    const viewer = await signUp('lisa@example.com');
    const s = await register();
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth }, payload: { userRef: '1' } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie: owner }, payload: { code } });
    const member = (await app.inject({ method: 'POST', url: '/api/server/member-code', headers: { authorization: s.auth }, payload: { userRef: '7' } })).json();
    await app.inject({ method: 'POST', url: '/api/join', headers: { cookie: viewer }, payload: { code: member.code } });
    const beat = async () => (await app.inject({ method: 'POST', url: '/api/server/heartbeat', headers: { authorization: s.auth }, payload: { name: 'Thuis', version: '0.10.11' } })).json();
    // Nobody pays: no relay, nobody watches away from home.
    expect(await beat()).toMatchObject({ relay: { allowed: false, usable: false }, remoteUsers: [] });
    expect((await app.inject({ method: 'POST', url: '/api/server/relay', headers: { authorization: s.auth }, payload: { enabled: true } })).statusCode).toBe(402);

    // Lisa takes a viewer plan: only she may, and the relay may connect for her.
    const lisa = db.select().from(accounts).where(eq(accounts.email, 'lisa@example.com')).get()!.id;
    const given = await app.inject({ method: 'POST', url: '/api/ceo/access', headers: { cookie: boss }, payload: { accountId: lisa, type: 'customer', plan: 'viewer', until: clock + 90 * 86_400_000 } });
    expect(given.json()).toMatchObject({ plan: 'viewer', status: 'active' });
    expect(await beat()).toMatchObject({ relay: { allowed: false, usable: true }, remoteUsers: ['7'] });
    expect((await app.inject({ method: 'POST', url: '/api/server/relay', headers: { authorization: s.auth }, payload: { enabled: true } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/account', headers: { cookie: viewer } })).json().remote).toEqual({ active: true, kind: 'viewer', until: clock + 90 * 86_400_000 });
    expect((await app.inject({ url: '/api/ceo/customers?q=lisa', headers: { cookie: boss } })).json().customers[0].access).toMatchObject({ plan: 'viewer' });

    // Lifetime: no end date.
    await app.inject({ method: 'POST', url: '/api/ceo/access', headers: { cookie: boss }, payload: { accountId: lisa, type: 'free', plan: 'viewer', until: null, note: 'lifetime' } });
    clock += 400 * 86_400_000;
    const later = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'lisa@example.com', password: 'correct-horse' } });
    expect((await app.inject({ url: '/api/account', headers: { cookie: cookieOf(later) } })).json().remote).toMatchObject({ active: true, kind: 'viewer', until: null });
  });
});

describe('invitations', () => {
  it('lets someone accept an invitation once, within seven days, after which the server knows their account', async () => {
    const owner = await signUp('justin@example.com');
    const s = await register();
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth }, payload: { userRef: '1' } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie: owner }, payload: { code } });

    const made = await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'inv-abc123' } });
    expect(made.statusCode).toBe(200);
    const { url } = made.json();
    expect(url).toMatch(/^https:\/\/vidalune\.example\/invite#[\w-]{40,}$/);
    const token = url.split('#')[1];

    // Before signing in: only which server it is for.
    expect((await app.inject({ method: 'POST', url: '/api/invite', payload: { token } })).json()).toMatchObject({ server: 'Thuis' });
    expect((await app.inject({ method: 'POST', url: '/api/invite', payload: { token: 'x'.repeat(43) } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/invite/accept', payload: { token } })).statusCode).toBe(401);
    // The owner already uses it.
    expect((await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: owner }, payload: { token } })).statusCode).toBe(409);

    const lisa = await signUp('lisa@example.com');
    const accepted = await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: lisa }, payload: { token } });
    expect(accepted.json()).toMatchObject({ id: s.id, name: 'Thuis' });
    expect((await app.inject({ url: '/api/servers', headers: { cookie: lisa } })).json()).toMatchObject([{ id: s.id, role: 'member' }]);
    // Used once.
    const tom = await signUp('tom@example.com');
    expect((await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: tom }, payload: { token } })).statusCode).toBe(404);

    // Opening it: the server learns who, as the invitation, and makes a user for them.
    const { ticket } = (await app.inject({ method: 'POST', url: `/api/servers/${s.id}/open`, headers: { cookie: lisa } })).json();
    expect((await app.inject({ method: 'POST', url: '/api/server/ticket', headers: { authorization: s.auth }, payload: { ticket } })).json()).toEqual({ email: 'lisa@example.com', userRef: 'invite:inv-abc123', owner: false });
    expect((await app.inject({ method: 'POST', url: '/api/server/invites/inv-abc123/user', headers: { authorization: s.auth }, payload: { userRef: '9' } })).json()).toEqual({ ok: true });
    const again = (await app.inject({ method: 'POST', url: `/api/servers/${s.id}/open`, headers: { cookie: lisa } })).json();
    expect((await app.inject({ method: 'POST', url: '/api/server/ticket', headers: { authorization: s.auth }, payload: { ticket: again.ticket } })).json()).toEqual({ email: 'lisa@example.com', userRef: '9', owner: false });
    expect((await app.inject({ url: '/api/server/members', headers: { authorization: s.auth } })).json()).toContainEqual({ userRef: '9', email: 'lisa@example.com' });

    // Expired after seven days.
    const late = (await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'inv-late01' } })).json();
    clock += 8 * 86_400_000;
    expect((await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: tom }, payload: { token: late.url.split('#')[1] } })).statusCode).toBe(404);
  });

  it('stops working when withdrawn, also after it was accepted', async () => {
    const owner = await signUp('justin@example.com');
    const s = await register();
    // Not linked yet: no invitations.
    expect((await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'inv-abc123' } })).statusCode).toBe(409);
    const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: s.auth } })).json();
    await app.inject({ method: 'POST', url: '/api/link', headers: { cookie: owner }, payload: { code } });
    expect((await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'bad ref' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/server/invites', payload: { ref: 'inv-abc123' } })).statusCode).toBe(401);

    const first = (await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'inv-abc123' } })).json();
    await app.inject({ method: 'DELETE', url: '/api/server/invites/inv-abc123', headers: { authorization: s.auth } });
    const lisa = await signUp('lisa@example.com');
    expect((await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: lisa }, payload: { token: first.url.split('#')[1] } })).statusCode).toBe(404);

    const second = (await app.inject({ method: 'POST', url: '/api/server/invites', headers: { authorization: s.auth }, payload: { ref: 'inv-def456' } })).json();
    await app.inject({ method: 'POST', url: '/api/invite/accept', headers: { cookie: lisa }, payload: { token: second.url.split('#')[1] } });
    expect((await app.inject({ url: '/api/servers', headers: { cookie: lisa } })).json()).toHaveLength(1);
    await app.inject({ method: 'DELETE', url: '/api/server/invites/inv-def456', headers: { authorization: s.auth } });
    expect((await app.inject({ url: '/api/servers', headers: { cookie: lisa } })).json()).toEqual([]);
    expect((await app.inject({ method: 'POST', url: '/api/server/invites/inv-def456/user', headers: { authorization: s.auth }, payload: { userRef: '9' } })).statusCode).toBe(404);
  });
});
