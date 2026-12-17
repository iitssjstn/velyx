import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { movies, shows, users } from '../src/db/schema.js';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';

let env: TestEnv;
let admin: string;
let frozen: number;
let heat: number;
let unrated: number;
let showId: number;

beforeEach(async () => {
  env = await createTestEnv();
  admin = await setupAdmin(env.app);
  touch(path.join(env.mediaDir, 'movies', 'Frozen (2013).mkv'));
  touch(path.join(env.mediaDir, 'movies', 'Heat (1995).mkv'));
  touch(path.join(env.mediaDir, 'movies', 'Mystery (2001).mkv'));
  touch(path.join(env.mediaDir, 'tv', 'Bluey', 'S01E01.mkv'));
  await addLibrary(env, admin, 'movies', 'movies');
  await addLibrary(env, admin, 'shows', 'tv');
  const all = (await call('GET', '/api/movies', admin)).json().items as Array<{ id: number; title: string }>;
  frozen = all.find((m) => m.title === 'Frozen')!.id;
  heat = all.find((m) => m.title === 'Heat')!.id;
  unrated = all.find((m) => m.title === 'Mystery')!.id;
  showId = (await call('GET', '/api/shows', admin)).json().items[0].id;
  // Ratings as the metadata would store them (Mystery has none).
  env.ctx.db.update(movies).set({ minAge: 6 }).where(eq(movies.id, frozen)).run();
  env.ctx.db.update(movies).set({ minAge: 16 }).where(eq(movies.id, heat)).run();
  env.ctx.db.update(shows).set({ minAge: 0 }).where(eq(shows.id, showId)).run();
});
afterEach(async () => {
  await env.cleanup();
});

function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, cookie: string, payload?: object) {
  return env.app.inject({ method, url, headers: { cookie }, payload });
}
async function addProfile(cookie: string, body: object) {
  const res = await call('POST', '/api/profiles', cookie, body);
  expect(res.statusCode).toBe(200);
  return res.json() as { id: number; name: string; hasPin: boolean; maxAge: number | null };
}
async function select(cookie: string, id: number, pin?: string) {
  return call('POST', '/api/profiles/select', cookie, pin ? { id, pin } : { id });
}

describe('profiles', () => {
  it('lists the main profile and added ones, at most 5', async () => {
    const list = (await call('GET', '/api/profiles', admin)).json();
    expect(list.profiles).toHaveLength(1);
    expect(list.profiles[0]).toMatchObject({ main: true, name: 'admin', hasPin: false, maxAge: null });
    expect(list.canManage).toBe(true);
    for (const name of ['Sam', 'Noor', 'Lieke', 'Jip']) await addProfile(admin, { name });
    expect((await call('POST', '/api/profiles', admin, { name: 'Six' })).statusCode).toBe(409);
    expect((await call('GET', '/api/profiles', admin)).json().profiles.map((p: { name: string }) => p.name)).toEqual(['admin', 'Sam', 'Noor', 'Lieke', 'Jip']);
    // Profiles are not users: the user list and the counts leave them out.
    expect((await call('GET', '/api/users', admin)).json()).toHaveLength(1);
  });

  it('keeps progress and lists per profile', async () => {
    const sam = await addProfile(admin, { name: 'Sam' });
    await call('POST', '/api/progress', admin, { movieId: heat, positionSec: 600, durationSec: 6000 });
    await call('POST', '/api/watchlist', admin, { movieId: heat });
    expect((await select(admin, sam.id)).statusCode).toBe(200);
    const me = (await call('GET', '/api/auth/me', admin)).json();
    expect(me.profile).toMatchObject({ id: sam.id, name: 'Sam', main: false, count: 2 });
    expect((await call('GET', '/api/progress', admin)).json()).toEqual([]);
    expect((await call('GET', '/api/watchlist', admin)).json()).toHaveLength(0);
    await call('POST', '/api/progress', admin, { movieId: frozen, positionSec: 60, durationSec: 6000 });
    // Back on the main profile: its own progress, not Sam's.
    await select(admin, (await call('GET', '/api/profiles', admin)).json().profiles[0].id);
    const mine = (await call('GET', '/api/progress', admin)).json() as Array<{ movieId: number }>;
    expect(mine.map((p) => p.movieId)).toEqual([heat]);
  });

  it('asks for the PIN of a protected profile and slows down guessing', async () => {
    const sam = await addProfile(admin, { name: 'Sam', pin: '1234' });
    expect(sam.hasPin).toBe(true);
    expect((await select(admin, sam.id)).statusCode).toBe(403);
    expect((await select(admin, sam.id, '9999')).statusCode).toBe(403);
    expect((await select(admin, sam.id, '1234')).statusCode).toBe(200);
    // Already on it: no PIN needed to "switch" to the same one.
    expect((await select(admin, sam.id)).statusCode).toBe(200);
    for (let i = 0; i < 5; i++) await select(admin, (await call('GET', '/api/profiles', admin)).json().profiles[0].id);
    const other = await createUser(env.app, admin, 'viewer');
    const kid = await addProfile(other.cookie, { name: 'Kid', pin: '4321' });
    for (let i = 0; i < 5; i++) expect((await select(other.cookie, kid.id, '0000')).statusCode).toBe(403);
    expect((await select(other.cookie, kid.id, '4321')).statusCode).toBe(429);
    expect((await call('POST', '/api/profiles', admin, { name: 'X', pin: '12' })).statusCode).toBe(400);
  });

  it('is managed from the main profile only, and only within the own account', async () => {
    const sam = await addProfile(admin, { name: 'Sam' });
    await select(admin, sam.id);
    expect((await call('POST', '/api/profiles', admin, { name: 'Other' })).statusCode).toBe(403);
    expect((await call('PATCH', `/api/profiles/${sam.id}`, admin, { name: 'Sammy' })).statusCode).toBe(403);
    const other = await createUser(env.app, admin, 'viewer');
    expect((await select(other.cookie, sam.id)).statusCode).toBe(404);
    expect((await call('DELETE', `/api/profiles/${sam.id}`, other.cookie)).statusCode).toBe(404);
  });

  it('never signs in as a profile', async () => {
    const sam = await addProfile(admin, { name: 'Sam' });
    const row = env.ctx.db.select().from(users).all().find((u) => u.id === sam.id)!;
    const res = await env.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: row.username, password: '!' } });
    expect(res.statusCode).toBe(401);
  });

  it('changes the account password from any profile', async () => {
    const sam = await addProfile(admin, { name: 'Sam' });
    await select(admin, sam.id);
    const res = await call('POST', '/api/account/password', admin, { currentPassword: 'correct-horse', newPassword: 'another-horse-1', signOutOthers: false });
    expect(res.statusCode).toBe(200);
    const login = await env.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'admin', password: 'another-horse-1' } });
    expect(login.statusCode).toBe(200);
  });

  it('removes a profile with what it watched, and signs out devices watching as it', async () => {
    const sam = await addProfile(admin, { name: 'Sam' });
    const login = await env.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'admin', password: 'correct-horse' } });
    const phone = `velyx_session=${login.cookies.find((c) => c.name === 'velyx_session')!.value}`;
    await select(phone, sam.id);
    await call('POST', '/api/progress', phone, { movieId: heat, positionSec: 600, durationSec: 6000 });
    expect((await call('DELETE', `/api/profiles/${sam.id}`, admin)).statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', phone)).statusCode).toBe(401);
    expect((await call('GET', '/api/profiles', admin)).json().profiles).toHaveLength(1);
    const mainId = (await call('GET', '/api/profiles', admin)).json().profiles[0].id;
    expect((await call('DELETE', `/api/profiles/${mainId}`, admin)).statusCode).toBe(400);
  });

  it('lets an administrator remove a forgotten PIN or a profile of any user', async () => {
    const other = await createUser(env.app, admin, 'viewer');
    const kid = await addProfile(other.cookie, { name: 'Kid', pin: '4321' });
    const listed = (await call('GET', `/api/users/${other.id}/profiles`, admin)).json();
    expect(listed.map((p: { name: string }) => p.name)).toEqual(['viewer', 'Kid']);
    expect((await call('DELETE', `/api/users/${other.id}/profiles/${kid.id}/pin`, admin)).statusCode).toBe(200);
    expect((await select(other.cookie, kid.id)).statusCode).toBe(200);
    expect((await call('GET', `/api/users/${other.id}/profiles`, other.cookie)).statusCode).toBe(403);
    // A profile id is not a user id for the user pages.
    expect((await call('GET', `/api/users/${kid.id}/profiles`, admin)).statusCode).toBe(404);
  });
});

describe('kids profiles', () => {
  async function kids(age: number) {
    const k = await addProfile(admin, { name: 'Kid', maxAge: age });
    expect((await select(admin, k.id)).statusCode).toBe(200);
    return k;
  }

  it('only shows titles rated for the age, also when searching or opening them', async () => {
    const mainId = (await call('GET', '/api/profiles', admin)).json().profiles[0].id;
    expect((await call('PATCH', `/api/profiles/${mainId}`, admin, { pin: '1234' })).statusCode).toBe(200);
    await kids(9);
    const list = (await call('GET', '/api/movies', admin)).json();
    expect(list.items.map((m: { id: number }) => m.id)).toEqual([frozen]);
    expect((await call('GET', '/api/shows', admin)).json().total).toBe(1);
    expect((await call('GET', `/api/movies/${heat}`, admin)).statusCode).toBe(404);
    expect((await call('GET', `/api/movies/${unrated}`, admin)).statusCode).toBe(404);
    expect((await call('GET', `/api/movies/${frozen}`, admin)).statusCode).toBe(200);
    expect((await call('GET', '/api/search?q=heat', admin)).json().movies).toHaveLength(0);
    const heatFile = (await (async () => {
      expect((await select(admin, mainId, '1234')).statusCode).toBe(200);
      return (await call('GET', `/api/movies/${heat}`, admin)).json().files[0].id;
    })()) as number;
    const kid = (await call('GET', '/api/profiles', admin)).json().profiles[1].id;
    await select(admin, kid);
    expect((await call('GET', `/api/media/${heatFile}/stream`, admin)).statusCode).toBe(404);
    expect((await call('POST', '/api/progress', admin, { movieId: heat, positionSec: 1, durationSec: 100 })).statusCode).toBe(404);
  });

  it('is no administrator and has no Seerr, also on an administrator account', async () => {
    await kids(12);
    expect((await call('GET', '/api/users', admin)).statusCode).toBe(403);
    expect((await call('GET', '/api/seerr', admin)).json().enabled).toBe(false);
    expect((await call('GET', '/api/seerr/requests', admin)).statusCode).toBe(403);
  });

  it('can only move to a profile with fewer limits when that profile has a PIN', async () => {
    const mainId = (await call('GET', '/api/profiles', admin)).json().profiles[0].id;
    const sam = await addProfile(admin, { name: 'Sam' });
    const teen = await addProfile(admin, { name: 'Teen', maxAge: 16 });
    const small = await addProfile(admin, { name: 'Small', maxAge: 6 });
    // The warning lists every profile a kids profile could open up to without a PIN.
    expect((await call('GET', '/api/profiles', admin)).json().needPin.sort()).toEqual([mainId, sam.id, teen.id].sort());
    expect((await select(admin, small.id)).statusCode).toBe(200);
    const out = await select(admin, mainId);
    expect(out.statusCode).toBe(403);
    expect(out.json().error).toContain('admin');
    expect((await select(admin, sam.id)).statusCode).toBe(403);
    expect((await select(admin, teen.id)).statusCode).toBe(403);
    // Still on the kids profile.
    expect((await call('GET', '/api/movies', admin)).json().items.map((m: { id: number }) => m.id)).toEqual([frozen]);
    // From the main profile (reached here with a fresh sign-in) a PIN opens the way.
    env.ctx.db.update(users).set({ pinHash: await hashPassword('4321') }).where(eq(users.id, mainId)).run();
    expect((await select(admin, mainId)).statusCode).toBe(403);
    expect((await select(admin, mainId, '4321')).statusCode).toBe(200);
    expect((await call('GET', '/api/profiles', admin)).json().needPin.sort()).toEqual([sam.id, teen.id].sort());
    // Moving to a stricter profile needs nothing.
    expect((await select(admin, teen.id)).statusCode).toBe(200);
    expect((await select(admin, small.id)).statusCode).toBe(200);
  });

  it('sees more with a higher age', async () => {
    await kids(16);
    expect((await call('GET', '/api/movies', admin)).json().items.map((m: { id: number }) => m.id).sort()).toEqual([frozen, heat].sort());
  });
});
