import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';
import { episodes, mediaFiles, movies, seerrRequests, shows, users } from '../src/db/schema.js';
import { browserBase, isContainerHost } from '../src/services/arr.js';

const KEY = 'arr-api-key-1234567890';
let env: TestEnv;
let admin: string;
let calls: Array<{ method: string; path: string; body: unknown }>;
let arrDown = false;
/** Radarr/Sonarr deletes the folder itself, like the real ones do with deleteFiles=true. */
let arrDeletes: string | null = null;
let seerrCalls: string[];

const fakeArr = async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const method = init?.method ?? 'GET';
  if (url.host === 'seerr.local:5055') {
    seerrCalls.push(`${method} ${url.pathname.replace('/api/v1', '')}`);
    if (url.pathname.endsWith('/status')) return Response.json({ version: '3.0.0' });
    if (url.pathname === '/api/v1/request' && method === 'GET') return Response.json({ results: [] });
    if (url.pathname === '/api/v1/movie/949') return Response.json({ id: 949, title: 'Heat', mediaInfo: { id: 77, status: 5, requests: [{ id: 12, status: 2 }] } });
    return new Response(null, { status: method === 'DELETE' ? 204 : 404 });
  }
  if (url.host !== 'arr.local:8989' && url.host !== 'sonarr:8989') throw new Error('network disabled in tests');
  calls.push({ method, path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  if (url.pathname.endsWith('/system/status')) return Response.json({ version: '4.0.0' });
  if (arrDown) return new Response(null, { status: 500 });
  if (method === 'DELETE' && arrDeletes) fs.rmSync(arrDeletes, { recursive: true, force: true });
  if (method !== 'GET') return new Response(null, { status: 200 });
  if (url.pathname.endsWith('/movie')) return Response.json([{ id: 8, title: 'Heat', tmdbId: 949, titleSlug: 'heat-949' }]);
  if (url.pathname.endsWith('/series')) return Response.json([{ id: 4, title: 'Reacher', tmdbId: 108978, tvdbId: 366924, titleSlug: 'reacher' }]);
  if (url.pathname.endsWith('/episode'))
    return Response.json([
      { id: 101, seasonNumber: 1, episodeNumber: 1 },
      { id: 102, seasonNumber: 1, episodeNumber: 2 },
      { id: 201, seasonNumber: 2, episodeNumber: 1 },
    ]);
  return new Response(null, { status: 404 });
};

const films = () => path.join(env.mediaDir, 'films');
const tv = () => path.join(env.mediaDir, 'tv');
const post = (payload: object, cookie = admin) => env.app.inject({ method: 'POST', url: '/api/admin/titles/delete', headers: { cookie }, payload });
const heat = () => env.ctx.db.select().from(movies).where(eq(movies.title, 'Heat')).get();
const reacher = () => env.ctx.db.select().from(shows).get()!;
const connect = (service: 'sonarr' | 'radarr') => env.app.inject({ method: 'PUT', url: `/api/admin/arr/${service}`, headers: { cookie: admin }, payload: { url: `http://arr.local:8989/${service}`, apiKey: KEY } });

beforeEach(async () => {
  calls = [];
  seerrCalls = [];
  arrDown = false;
  arrDeletes = null;
  env = await createTestEnv({ fetchImpl: fakeArr });
  admin = await setupAdmin(env.app, 'justin');
  for (const f of ['Heat (1995)/Heat.1995.mkv', 'Alien (1979)/Alien.1979.mkv']) touch(path.join(films(), f), 'x'.repeat(100));
  for (const f of ['S01E01.mkv', 'S01E02.mkv', 'S02E01.mkv']) touch(path.join(tv(), 'Reacher', f), 'x'.repeat(100));
  await addLibrary(env, admin, 'movies', 'films');
  await addLibrary(env, admin, 'shows', 'tv');
  env.ctx.db.update(movies).set({ tmdbId: 949 }).where(eq(movies.title, 'Heat')).run();
  env.ctx.db.update(shows).set({ tmdbId: 108978, tvdbId: 366924 }).run();
});
afterEach(async () => {
  await env.ctx.scans.whenIdle();
  await env.cleanup();
});

describe('deleting a title from its page', () => {
  it('deletes a movie for an administrator, also with deleting off in clean-up, and logs it', async () => {
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.json()).toEqual({ deleted: 1, failed: [], via: null, request: null });
    expect(fs.existsSync(path.join(films(), 'Heat (1995)/Heat.1995.mkv'))).toBe(false);
    expect(fs.existsSync(path.join(films(), 'Alien (1979)/Alien.1979.mkv'))).toBe(true);
    await env.ctx.scans.whenIdle();
    expect(heat()).toBeUndefined();
    const audit = JSON.stringify((await env.app.inject({ url: '/api/admin/audit', headers: { cookie: admin } })).json());
    expect(audit).toContain('title.deleted');
    expect(audit).toContain('Heat');
  });

  it('deletes one season of a show and keeps the others', async () => {
    const res = await post({ type: 'show', id: reacher().id, season: 1, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 2, via: null });
    expect(fs.existsSync(path.join(tv(), 'Reacher/S01E01.mkv'))).toBe(false);
    expect(fs.existsSync(path.join(tv(), 'Reacher/S02E01.mkv'))).toBe(true);
    await env.ctx.scans.whenIdle();
    expect(env.ctx.db.select().from(episodes).all().map((e) => e.seasonNumber)).toEqual([2]);
  });

  it('deletes one episode of a show and keeps the rest of its season', async () => {
    const ep = env.ctx.db.select().from(episodes).all().find((e) => e.seasonNumber === 1 && e.episodeNumber === 2)!;
    const res = await post({ type: 'show', id: reacher().id, episode: ep.id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 1, via: null });
    expect(fs.existsSync(path.join(tv(), 'Reacher/S01E02.mkv'))).toBe(false);
    expect(fs.existsSync(path.join(tv(), 'Reacher/S01E01.mkv'))).toBe(true);
    await env.ctx.scans.whenIdle();
    expect(env.ctx.db.select().from(episodes).all().map((e) => `${e.seasonNumber}x${e.episodeNumber}`).sort()).toEqual(['1x1', '2x1']);
    const audit = JSON.stringify((await env.app.inject({ url: '/api/admin/audit', headers: { cookie: admin } })).json());
    expect(audit).toContain('Reacher · S01E02');
  });

  it('refuses an episode of another show, an episode with a season, and an episode of a movie', async () => {
    const ep = env.ctx.db.select().from(episodes).get()!;
    expect((await post({ type: 'show', id: reacher().id + 1, episode: ep.id, confirm: true })).statusCode).toBe(404);
    expect((await post({ type: 'show', id: reacher().id, episode: ep.id, season: 1, confirm: true })).statusCode).toBe(400);
    expect((await post({ type: 'movie', id: heat()!.id, episode: ep.id, confirm: true })).statusCode).toBe(400);
    expect((await post({ type: 'show', id: reacher().id, episode: 0, confirm: true })).statusCode).toBe(400);
    expect(env.ctx.db.select().from(mediaFiles).all()).toHaveLength(5);
  });

  it('is for administrators only and needs a confirmation', async () => {
    const viewer = await createUser(env.app, admin, 'viewer');
    expect((await post({ type: 'movie', id: heat()!.id, confirm: true }, viewer.cookie)).statusCode).toBe(403);
    expect((await post({ type: 'movie', id: heat()!.id })).statusCode).toBe(400);
    expect((await post({ type: 'movie', id: heat()!.id, confirm: true, path: '/' })).statusCode).toBe(400);
    expect((await post({ type: 'movie', id: heat()!.id, season: 1, confirm: true })).statusCode).toBe(400);
    expect((await post({ type: 'movie', id: 9999, confirm: true })).statusCode).toBe(404);
    expect(fs.existsSync(path.join(films(), 'Heat (1995)/Heat.1995.mkv'))).toBe(true);
  });

  it('refuses while someone watches it', async () => {
    const me = env.ctx.db.select().from(users).where(eq(users.username, 'justin')).get()!;
    const file = env.ctx.db.select().from(mediaFiles).where(eq(mediaFiles.movieId, heat()!.id)).get()!;
    env.ctx.streams.touch(me, file.id, 'direct', null);
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.statusCode).toBe(409);
    expect(fs.existsSync(path.join(films(), 'Heat (1995)/Heat.1995.mkv'))).toBe(true);
  });

  it('removes a movie in Radarr too, so it is not downloaded again', async () => {
    await connect('radarr');
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 1, via: 'radarr' });
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/radarr/api/v3/movie/8?deleteFiles=true&addImportExclusion=false');
    expect(fs.existsSync(path.join(films(), 'Heat (1995)/Heat.1995.mkv'))).toBe(false);
  });

  it('counts what Radarr already deleted as deleted, not as a failure', async () => {
    await connect('radarr');
    arrDeletes = path.join(films(), 'Heat (1995)');
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.json()).toEqual({ deleted: 1, failed: [], via: 'radarr', request: null });
  });

  it('counts a whole show Sonarr already deleted as deleted, not as failures', async () => {
    await connect('sonarr');
    arrDeletes = path.join(tv(), 'Reacher');
    const res = await post({ type: 'show', id: reacher().id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 3, failed: [], via: 'sonarr' });
  });

  it('still reports a failure when the library folder itself is gone (not mounted)', async () => {
    fs.rmSync(films(), { recursive: true, force: true });
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 0, failed: [{ error: expect.any(String) }] });
  });

  it('stops Sonarr looking for a deleted season', async () => {
    await connect('sonarr');
    const res = await post({ type: 'show', id: reacher().id, season: 1, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 2, via: 'sonarr' });
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ method: 'PUT', path: '/sonarr/api/v3/episode/monitor', body: { episodeIds: [101, 102], monitored: false } });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('stops Sonarr looking for a deleted episode only', async () => {
    await connect('sonarr');
    const ep = env.ctx.db.select().from(episodes).all().find((e) => e.seasonNumber === 1 && e.episodeNumber === 2)!;
    const res = await post({ type: 'show', id: reacher().id, episode: ep.id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 1, via: 'sonarr' });
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ method: 'PUT', path: '/sonarr/api/v3/episode/monitor', body: { episodeIds: [102], monitored: false } });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('deletes nothing when Radarr fails (it would download it again)', async () => {
    await connect('radarr');
    arrDown = true;
    expect((await post({ type: 'movie', id: heat()!.id, confirm: true })).statusCode).toBe(502);
    expect(fs.existsSync(path.join(films(), 'Heat (1995)/Heat.1995.mkv'))).toBe(true);
  });

  it('removes the request too, in Seerr and in Vidalune, so it can be requested again', async () => {
    await env.app.inject({ method: 'PUT', url: '/api/admin/seerr', headers: { cookie: admin }, payload: { url: 'http://seerr.local:5055', apiKey: 'seerr-api-key-123456' } });
    const me = env.ctx.db.select().from(users).where(eq(users.username, 'justin')).get()!;
    env.ctx.db.insert(seerrRequests).values({ userId: me.id, seerrId: 12, mediaType: 'movie', tmdbId: 949, title: 'Heat', posterPath: null, state: 'available', createdAt: Date.now(), updatedAt: Date.now() }).run();
    const res = await post({ type: 'movie', id: heat()!.id, confirm: true });
    expect(res.json()).toMatchObject({ deleted: 1, request: 'cleared' });
    expect(seerrCalls).toEqual(expect.arrayContaining(['DELETE /request/12', 'DELETE /media/77']));
    expect(env.ctx.db.select().from(seerrRequests).all()).toEqual([]);
  });
});

describe('the page of a title in Sonarr or Radarr', () => {
  const link = (type: string, id: number | string, cookie = admin) => env.app.inject({ url: `/api/admin/arr/link/${type}/${id}`, headers: { cookie } });

  it('links a series to its page in Sonarr and a movie to its page in Radarr', async () => {
    await connect('sonarr');
    await connect('radarr');
    expect((await link('show', reacher().id)).json()).toEqual({ service: 'sonarr', url: 'http://arr.local:8989/sonarr/series/reacher' });
    expect((await link('movie', heat()!.id)).json()).toEqual({ service: 'radarr', url: 'http://arr.local:8989/radarr/movie/heat-949' });
  });

  it('uses the address for the browser when one is set (Vidalune itself reaches Sonarr by its container name)', async () => {
    const saved = await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr', apiKey: KEY, webUrl: 'https://sonarr.example.com/' } });
    expect(saved.json()).toMatchObject({ webUrl: 'https://sonarr.example.com' });
    expect((await link('show', reacher().id)).json().url).toBe('https://sonarr.example.com/series/reacher');
    // Saving again without the field keeps it; an empty one goes back to the same address.
    await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr' } });
    expect((await env.app.inject({ url: '/api/admin/arr', headers: { cookie: admin } })).json().sonarr.webUrl).toBe('https://sonarr.example.com');
    await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr', webUrl: '' } });
    expect((await link('show', reacher().id)).json().url).toBe('http://arr.local:8989/sonarr/series/reacher');
    const bad = await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr', webUrl: 'javascript:alert(1)' } });
    expect(bad.statusCode).toBe(400);
  });

  it('never links to a container name: uses the host the browser reached Vidalune at, or gives no link', async () => {
    const saved = await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin, host: '192.168.1.10:32400' }, payload: { url: 'http://sonarr:8989', apiKey: KEY } });
    expect(saved.json()).toMatchObject({ url: 'http://sonarr:8989', opensAt: 'http://192.168.1.10:8989' });
    const at = (host: string) => env.app.inject({ url: `/api/admin/arr/link/show/${reacher().id}`, headers: { cookie: admin, host } });
    expect((await at('192.168.1.10:32400')).json().url).toBe('http://192.168.1.10:8989/series/reacher');
    expect((await at('nas:32400')).json().url).toBe('http://nas:8989/series/reacher');
    // Through vidalune.com the host says nothing about the home network: no link instead of a broken one.
    expect((await at('app.vidalune.com')).json().url).toBeNull();
    expect((await env.app.inject({ url: '/api/admin/arr', headers: { cookie: admin, host: 'app.vidalune.com' } })).json().sonarr.opensAt).toBeNull();
    // An address for the browser always wins.
    await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://sonarr:8989', webUrl: 'https://sonarr.example.com' } });
    expect((await at('app.vidalune.com')).json().url).toBe('https://sonarr.example.com/series/reacher');
  });

  it('knows a container name from an address a browser can open', () => {
    expect(isContainerHost('sonarr')).toBe(true);
    for (const host of ['localhost', 'arr.local', '192.168.1.10', '[::1]', 'sonarr.example.com']) expect(isContainerHost(host)).toBe(false);
    expect(browserBase({ url: 'http://arr.local:8989' }, 'app.vidalune.com')).toBe('http://arr.local:8989');
    expect(browserBase({ url: 'http://radarr:7878/radarr' }, '10.0.0.5')).toBe('http://10.0.0.5:7878/radarr');
    expect(browserBase({ url: 'http://sonarr:8989' }, '[fd00::1]')).toBe('http://[fd00::1]:8989');
    expect(browserBase({ url: 'http://sonarr:8989' }, 'x.media.vidalune.com')).toBeNull();
    expect(browserBase({ url: 'http://sonarr:8989' }, null)).toBeNull();
    expect(browserBase({ url: 'http://sonarr:8989' }, 'bad host/')).toBeNull();
    expect(browserBase({ url: '' }, '10.0.0.5')).toBeNull();
  });

  it('gives no link without Sonarr, for a title Sonarr does not have, or when Sonarr does not answer', async () => {
    expect((await link('show', reacher().id)).json()).toEqual({ service: 'sonarr', url: null });
    await connect('radarr');
    expect((await link('movie', env.ctx.db.select().from(movies).where(eq(movies.title, 'Alien')).get()!.id)).json().url).toBeNull();
    await connect('sonarr');
    arrDown = true;
    expect((await link('show', reacher().id)).json().url).toBeNull();
  });

  it('is for administrators only and checks what it is asked', async () => {
    const viewer = await createUser(env.app, admin, 'viewer');
    await connect('sonarr');
    expect((await link('show', reacher().id, viewer.cookie)).statusCode).toBe(403);
    expect((await link('person', 1)).statusCode).toBe(400);
    expect((await link('show', 999999)).statusCode).toBe(404);
  });
});
