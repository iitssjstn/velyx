import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';
import { episodes, movies, shows, watchProgress } from '../src/db/schema.js';
import { jellyfinIds, plexGuidIds } from '../src/services/history-import.js';

const PLEX_TOKEN = 'plex-token-1234567890';
const JF_KEY = 'jellyfin-key-1234567890';
let env: TestEnv;
let admin: string;
let requests: string[];
let seenHeaders: Array<Record<string, string>>;
const DAY = 86_400_000;
const LAST = Date.UTC(2026, 5, 1); // when things were last watched on the other server

/** A fake Plex: the owner's library (with their watched state) and the server's history for account 7. */
function plex(url: URL, headers: Record<string, string>): Response {
  if (headers['X-Plex-Token'] !== PLEX_TOKEN) return new Response('Unauthorized', { status: 401 });
  const json = (MediaContainer: object) => Response.json({ MediaContainer });
  const p = url.pathname;
  if (p === '/accounts') return json({ Account: [{ id: 0, name: '' }, { id: 1, name: 'justin' }, { id: 7, name: 'anna' }] });
  if (p === '/library/sections') return json({ Directory: [{ key: '1', type: 'movie' }, { key: '2', type: 'show' }, { key: '3', type: 'artist' }] });
  const type = url.searchParams.get('type');
  if (p === '/library/sections/1/all' && type === '1')
    return json({
      totalSize: 3,
      Metadata: [
        { ratingKey: '10', title: 'Heat', year: 1995, Guid: [{ id: 'imdb://tt0113277' }, { id: 'tmdb://949' }], viewCount: 2, lastViewedAt: LAST / 1000, duration: 6_000_000 },
        { ratingKey: '11', title: 'Alien', year: 1979, guid: 'com.plexapp.agents.imdb://tt0078748?lang=en', viewOffset: 1_200_000, lastViewedAt: LAST / 1000, duration: 7_000_000 },
        { ratingKey: '12', title: 'Not Here', year: 2001, Guid: [{ id: 'tmdb://5555' }], viewCount: 1, lastViewedAt: LAST / 1000 },
      ],
    });
  if (p === '/library/sections/2/all' && type === '2') return json({ Metadata: [{ ratingKey: '20', title: 'Reacher', Guid: [{ id: 'tvdb://366924' }] }] });
  if (p === '/library/sections/2/all' && type === '4')
    return json({
      Metadata: [
        { ratingKey: '21', grandparentRatingKey: '20', parentIndex: 1, index: 1, viewCount: 1, lastViewedAt: LAST / 1000, duration: 3_000_000 },
        { ratingKey: '22', grandparentRatingKey: '20', parentIndex: 1, index: 2, viewOffset: 600_000, lastViewedAt: LAST / 1000, duration: 3_000_000 },
      ],
    });
  if (p === '/status/sessions/history/all' && url.searchParams.get('accountID') === '7')
    return json({
      Metadata: [
        { ratingKey: '22', type: 'episode', viewedAt: LAST / 1000 },
        { ratingKey: '10', type: 'movie', viewedAt: LAST / 1000 },
        { ratingKey: '10', type: 'movie', viewedAt: LAST / 1000 - 86_400 },
      ],
    });
  return new Response(null, { status: 404 });
}

/** A fake Jellyfin 10.10 with one user. */
function jellyfin(url: URL, headers: Record<string, string>): Response {
  if (!headers.Authorization?.includes(`Token="${JF_KEY}"`)) return new Response('Unauthorized', { status: 401 });
  if (url.pathname === '/jellyfin/Users') return Response.json([{ Id: 'u1', Name: 'Noor' }]);
  if (url.pathname !== '/jellyfin/Items' || url.searchParams.get('userId') !== 'u1') return new Response(null, { status: 404 });
  const types = url.searchParams.get('IncludeItemTypes');
  const filter = url.searchParams.get('Filters');
  const items: object[] = [];
  const played = { Played: true, PlayCount: 1, PlaybackPositionTicks: 0, LastPlayedDate: new Date(LAST).toISOString() };
  if (types === 'Movie' && filter === 'IsPlayed') items.push({ Id: 'm1', Name: 'Heat', ProductionYear: 1995, ProviderIds: { Tmdb: '949', Imdb: 'tt0113277' }, RunTimeTicks: 6_000 * 10_000_000, UserData: played });
  if (types === 'Episode' && filter === 'IsPlayed') items.push({ Id: 'e1', SeriesId: 's1', SeriesName: 'Reacher', ParentIndexNumber: 1, IndexNumber: 2, UserData: played });
  if (types === 'Episode' && filter === 'IsResumable')
    items.push({ Id: 'e2', SeriesId: 's1', SeriesName: 'Reacher', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 3_000 * 10_000_000, UserData: { Played: false, PlaybackPositionTicks: 900 * 10_000_000, LastPlayedDate: new Date(LAST).toISOString() } });
  if (types === 'Series') items.push({ Id: 's1', Name: 'Reacher', ProviderIds: { Tmdb: '108978' } });
  return Response.json({ Items: items, TotalRecordCount: items.length });
}

const fakeFetch = async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const headers = (init?.headers ?? {}) as Record<string, string>;
  if (url.host === 'plex.local:32400') {
    requests.push(`${url.pathname}${url.search}`);
    seenHeaders.push(headers);
    return plex(url, headers);
  }
  if (url.host === 'jf.local:8096') {
    requests.push(`${url.pathname}${url.search}`);
    seenHeaders.push(headers);
    return jellyfin(url, headers);
  }
  throw new Error('network disabled in tests');
};

const post = (url: string, payload: object, cookie = admin) => env.app.inject({ method: 'POST', url, headers: { cookie }, payload });
const plexBody = { source: 'plex', url: 'http://plex.local:32400/', token: PLEX_TOKEN };
const jfBody = { source: 'jellyfin', url: 'http://jf.local:8096/jellyfin', token: JF_KEY };
const id = (table: typeof movies, title: string) => env.ctx.db.select().from(table).where(eq(table.title, title)).get()!.id;
const episodeId = (n: number) => env.ctx.db.select().from(episodes).where(and(eq(episodes.seasonNumber, 1), eq(episodes.episodeNumber, n))).get()!.id;
const progress = (userId: number) => env.ctx.db.select().from(watchProgress).where(eq(watchProgress.userId, userId)).all();
let adminId: number;

beforeEach(async () => {
  requests = [];
  seenHeaders = [];
  env = await createTestEnv({ fetchImpl: fakeFetch });
  admin = await setupAdmin(env.app, 'justin');
  adminId = (await env.app.inject({ url: '/api/auth/me', headers: { cookie: admin } })).json().user.id;
  touch(path.join(env.mediaDir, 'films', 'Heat (1995)/Heat.1995.mkv'));
  touch(path.join(env.mediaDir, 'films', 'Alien (1979)/Alien.1979.mkv'));
  for (const f of ['S01E01.mkv', 'S01E02.mkv']) touch(path.join(env.mediaDir, 'tv', 'Reacher', f));
  await addLibrary(env, admin, 'movies', 'films');
  await addLibrary(env, admin, 'shows', 'tv');
  env.ctx.db.update(movies).set({ tmdbId: 949 }).where(eq(movies.title, 'Heat')).run();
  env.ctx.db.update(movies).set({ imdbId: 'tt0078748' }).where(eq(movies.title, 'Alien')).run();
  env.ctx.db.update(shows).set({ tmdbId: 108978, tvdbId: 366924 }).run();
});
afterEach(async () => {
  await env.ctx.scans.whenIdle();
  await env.cleanup();
});

describe('ids from the other server', () => {
  it('reads Plex guids, old and new', () => {
    expect(plexGuidIds(['tmdb://949', 'imdb://tt0113277', 'tvdb://1234'])).toEqual({ tmdb: 949, imdb: 'tt0113277', tvdb: 1234 });
    expect(plexGuidIds(['com.plexapp.agents.thetvdb://366924/1/2?lang=en'])).toEqual({ tvdb: 366924 });
    expect(plexGuidIds(['plex://movie/5d776', 'imdb://nonsense', null])).toEqual({});
  });
  it('reads Jellyfin provider ids', () => {
    expect(jellyfinIds({ Tmdb: '949', Imdb: 'tt0113277', Tvdb: '' })).toEqual({ tmdb: 949, imdb: 'tt0113277' });
    expect(jellyfinIds(null)).toEqual({});
  });
});

describe('history import', () => {
  it('is for administrators only and checks what it gets', async () => {
    const viewer = await createUser(env.app, admin, 'anna');
    expect((await post('/api/admin/history-import/users', plexBody, viewer.cookie)).statusCode).toBe(403);
    expect((await post('/api/admin/history-import/users', { ...plexBody, extra: 1 })).statusCode).toBe(400);
    expect((await post('/api/admin/history-import/users', { ...plexBody, source: 'other' })).statusCode).toBe(400);
    expect((await post('/api/admin/history-import/users', { ...plexBody, url: 'ftp://plex.local' })).statusCode).toBe(400);
    const wrong = await post('/api/admin/history-import/users', { ...plexBody, token: 'wrong-token-123456' });
    expect(wrong.statusCode).toBe(502);
    expect(wrong.json().error).toMatch(/refused the token/);
    expect(requests).toHaveLength(1);
    expect((await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '99', to: adminId }], apply: false })).statusCode).toBe(400);
    expect((await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '1', to: 9999 }], apply: false })).statusCode).toBe(400);
  });

  it('lists the Plex users and the Vidalune accounts and profiles to choose from', async () => {
    await env.app.inject({ method: 'POST', url: '/api/profiles', headers: { cookie: admin }, payload: { name: 'Sam' } });
    const res = await post('/api/admin/history-import/users', plexBody);
    expect(res.statusCode).toBe(200);
    expect(res.json().users).toEqual([
      { id: '1', name: 'justin', full: true },
      { id: '7', name: 'anna', full: false },
    ]);
    expect(res.json().targets).toEqual([
      { id: adminId, name: 'justin', profileOf: null },
      { id: expect.any(Number), name: 'Sam', profileOf: 'justin' },
    ]);
    // The token goes in a header, never in the address.
    expect(requests.join(' ')).not.toContain(PLEX_TOKEN);
    expect(JSON.stringify(res.json())).not.toContain(PLEX_TOKEN);
  });

  it('shows what it will do, then brings the Plex owner\'s watched titles and resume points', async () => {
    const preview = await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '1', to: adminId }], apply: false });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().results[0]).toMatchObject({ movies: 1, episodes: 1, inProgress: 2, missing: 1, missingTitles: ['Not Here (2001)'] });
    expect(progress(adminId)).toHaveLength(0);
    const readsBefore = requests.length;

    const run = await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '1', to: adminId }], apply: true });
    expect(run.json().results[0]).toMatchObject({ movies: 1, episodes: 1, inProgress: 2 });
    // What the preview read is reused: no second pass over the whole library.
    expect(requests.length - readsBefore).toBe(1); // only the user check
    const rows = progress(adminId);
    const heat = rows.find((r) => r.movieId === id(movies, 'Heat'))!;
    expect(heat).toMatchObject({ completed: true, playCount: 2, positionSec: 0, updatedAt: LAST });
    expect(rows.find((r) => r.movieId === id(movies, 'Alien'))).toMatchObject({ completed: false, positionSec: 1200, updatedAt: LAST });
    expect(rows.find((r) => r.episodeId === episodeId(1))).toMatchObject({ completed: true });
    expect(rows.find((r) => r.episodeId === episodeId(2))).toMatchObject({ completed: false, positionSec: 600 });

    // Importing again changes nothing.
    const again = await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '1', to: adminId }], apply: true });
    expect(again.json().results[0]).toMatchObject({ movies: 0, episodes: 0, inProgress: 0, unchanged: 4 });
    const audit = JSON.stringify((await env.app.inject({ url: '/api/admin/audit', headers: { cookie: admin } })).json());
    expect(audit).toContain('history.imported');
    expect(audit).not.toContain(PLEX_TOKEN);
  });

  it('brings what another Plex user watched from the server history', async () => {
    const anna = await createUser(env.app, admin, 'anna');
    const run = await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '7', to: anna.id }], apply: true });
    expect(run.json().results[0]).toMatchObject({ movies: 1, episodes: 1, inProgress: 0 });
    const rows = progress(anna.id);
    expect(rows.find((r) => r.movieId === id(movies, 'Heat'))).toMatchObject({ completed: true, playCount: 2 });
    expect(rows.find((r) => r.episodeId === episodeId(2))).toMatchObject({ completed: true });
    expect(progress(adminId)).toHaveLength(0);
  });

  it('never undoes what is already in Vidalune', async () => {
    const now = Date.now();
    env.ctx.db.insert(watchProgress).values({ userId: adminId, movieId: id(movies, 'Alien'), completed: true, playCount: 1, positionSec: 0, durationSec: 7000, updatedAt: now - DAY }).run();
    env.ctx.db.insert(watchProgress).values({ userId: adminId, episodeId: episodeId(2), completed: false, positionSec: 2000, durationSec: 3000, updatedAt: now }).run();
    const run = await post('/api/admin/history-import', { ...plexBody, pairs: [{ from: '1', to: adminId }], apply: true });
    expect(run.json().results[0]).toMatchObject({ movies: 1, episodes: 1, inProgress: 0, unchanged: 2 });
    const rows = progress(adminId);
    expect(rows.find((r) => r.movieId === id(movies, 'Alien'))).toMatchObject({ completed: true, positionSec: 0 });
    expect(rows.find((r) => r.episodeId === episodeId(2))).toMatchObject({ completed: false, positionSec: 2000 });
  });

  it('brings a Jellyfin user\'s history with one API key', async () => {
    const users = await post('/api/admin/history-import/users', jfBody);
    expect(users.json().users).toEqual([{ id: 'u1', name: 'Noor', full: true }]);
    const noor = await createUser(env.app, admin, 'noor');
    const run = await post('/api/admin/history-import', { ...jfBody, pairs: [{ from: 'u1', to: noor.id }], apply: true });
    expect(run.json().results[0]).toMatchObject({ movies: 1, episodes: 1, inProgress: 1, missing: 0 });
    const rows = progress(noor.id);
    expect(rows.find((r) => r.movieId === id(movies, 'Heat'))).toMatchObject({ completed: true, updatedAt: LAST });
    expect(rows.find((r) => r.episodeId === episodeId(2))).toMatchObject({ completed: true });
    expect(rows.find((r) => r.episodeId === episodeId(1))).toMatchObject({ completed: false, positionSec: 900 });
    expect(seenHeaders.every((h) => !JSON.stringify(h).includes('X-Emby-Token'))).toBe(true);
    expect(requests.join(' ')).not.toContain(JF_KEY);
  });
});
