import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { readFileSync } from 'node:fs';
import { libraries, mediaFiles, movies, seerrRequests, settings, users } from '../src/db/schema.js';
import { isAnime } from '../src/services/requests.js';
import { eq } from 'drizzle-orm';

// Stand-ins for TMDB, Seerr, Radarr and Sonarr. Requests go to Seerr until Vidalune is chosen; then
// Vidalune keeps them and sends approved ones to Radarr/Sonarr itself.
const SEERR_KEY = 'seerr-api-key-123456';
const RADARR_KEY = 'radarr-api-key-123456';
const SONARR_KEY = 'sonarr-api-key-123456';
let tmdbUp: boolean;
let seerrAsked: string[];
let seerrRequestsList: Array<Record<string, unknown>>;
let arrCalls: Array<{ method: string; path: string; body: unknown }>;
let radarrMovies: Array<Record<string, unknown>>;
let sonarrSeries: Array<Record<string, unknown>>;
let radarrRefuses: string | null;
let sonarrFinds: Array<Record<string, unknown>>;
let queue: Array<Record<string, unknown>>;
let sonarrEpisodes: Array<Record<string, unknown>>;
let seerrRequestGone: boolean;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const fake = async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const method = init?.method ?? 'GET';
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  if (u.host === 'api.themoviedb.org') {
    if (!tmdbUp) throw new Error('connect ECONNREFUSED');
    const p = u.pathname.replace('/3', '');
    if (p === '/movie/603') return json({ id: 603, title: 'The Matrix', release_date: '1999-03-30', overview: 'x', poster_path: '/m.jpg', genres: [] });
    if (p === '/tv/1399')
      return json({
        id: 1399,
        name: 'A Show',
        first_air_date: '2011-04-17',
        overview: 'y',
        poster_path: '/s.jpg',
        external_ids: { tvdb_id: 121361 },
        seasons: [
          { season_number: 0, episode_count: 5 },
          { season_number: 1, episode_count: 10 },
          { season_number: 2, episode_count: 10 },
          { season_number: 3, episode_count: 10 },
        ],
      });
    if (p === '/tv/1429')
      return json({ id: 1429, name: 'Attack on Titan', first_air_date: '2013-04-07', overview: 'z', poster_path: '/a.jpg', genres: [{ id: 16, name: 'Animation' }], original_language: 'ja', origin_country: ['JP'], external_ids: { tvdb_id: 267440 }, seasons: [{ season_number: 1, episode_count: 25 }] });
    // TMDB does not know the TVDB id of this one.
    if (p === '/tv/2500') return json({ id: 2500, name: 'A Trial', first_air_date: '2026-01-10', overview: 'v', poster_path: '/t.jpg', external_ids: { tvdb_id: null }, seasons: [{ season_number: 1, episode_count: 4 }] });
    if (p === '/trending/all/day') return json({ page: 1, total_pages: 1, results: [{ id: 603, media_type: 'movie', title: 'The Matrix', release_date: '1999-03-30' }] });
    return json({ status_message: 'not found' }, 404);
  }
  if (u.host === 'seerr.local:5055') {
    const path = u.pathname.replace('/api/v1', '');
    seerrAsked.push(`${method} ${path}`);
    if (path === '/status') return json({ version: '3.0.0' });
    if (path === '/request' && method === 'GET') return json({ pageInfo: { pages: 1 }, results: seerrRequestsList });
    if (path === '/request' && method === 'POST') return json({ id: 77, status: 1, media: { status: 2 } }, 201);
    const req = /^\/request\/(\d+)$/.exec(path);
    if (req && seerrRequestGone) return json({ message: 'Not found' }, 404);
    if (req) return json({ id: Number(req[1]), status: 1, media: { status: 2 }, seasons: [{ seasonNumber: 2 }] });
    if (path === '/discover/trending') return json({ page: 1, totalPages: 1, results: [{ id: 604, mediaType: 'movie', title: 'From Seerr', releaseDate: '2003-05-15' }] });
    if (/^\/(movie|tv)\/\d+$/.test(path)) return json({ id: 1 });
    return json({ message: 'Not found' }, 404);
  }
  if (u.host === 'arr.local:7878' || u.host === 'arr.local:8989') {
    const radarr = u.host === 'arr.local:7878';
    const key = ((init?.headers ?? {}) as Record<string, string>)['X-Api-Key'];
    if (key !== (radarr ? RADARR_KEY : SONARR_KEY)) return new Response(null, { status: 401 });
    const path = u.pathname.replace('/api/v3/', '');
    arrCalls.push({ method, path: path + u.search, body });
    if (path === 'system/status') return json({ version: '5.0.0' });
    if (path === 'qualityprofile') return json([{ id: 4, name: 'HD-1080p' }, { id: 6, name: 'Ultra-HD' }]);
    if (path === 'rootfolder') return json([{ id: 1, path: radarr ? '/movies' : '/tv', freeSpace: 1e12 }]);
    if (path === 'languageprofile') return new Response(null, { status: 404 });
    if (path === 'queue') return json({ records: queue });
    if (path === 'command') return json({ id: 1 }, 201);
    if (/^queue\/\d+$/.test(path) && method === 'DELETE') return new Response(null, { status: 200 });
    if (radarr && /^movie\/\d+$/.test(path) && method === 'DELETE') return new Response(null, { status: 200 });
    if (!radarr && /^series\/\d+$/.test(path) && method === 'DELETE') return new Response(null, { status: 200 });
    if (!radarr && path === 'episode' && method === 'GET') return json(sonarrEpisodes);
    if (!radarr && path === 'episode/monitor' && method === 'PUT') return json([], 202);
    if (radarr && path === 'movie' && method === 'GET') return json(radarrMovies);
    if (radarr && path === 'movie' && method === 'POST') {
      if (radarrRefuses) return json([{ propertyName: 'RootFolderPath', errorMessage: radarrRefuses }], 400);
      radarrMovies.push({ id: 31, title: body.title, tmdbId: body.tmdbId, monitored: true });
      return json({ id: 31 }, 201);
    }
    if (radarr && /^movie\/\d+$/.test(path) && method === 'GET') return json(radarrMovies.find((m) => `movie/${m.id}` === path));
    if (radarr && /^movie\/\d+$/.test(path) && method === 'PUT') return json(body, 202);
    if (!radarr && path === 'series/lookup') return json(sonarrFinds);
    if (!radarr && path === 'series' && method === 'GET') return json(sonarrSeries);
    if (!radarr && path === 'series' && method === 'POST') {
      sonarrSeries.push({ id: 9, title: body.title, tvdbId: body.tvdbId, tmdbId: body.tvdbId === 121361 ? 1399 : 0, monitored: true, seasons: body.seasons });
      return json({ id: 9 }, 201);
    }
    if (!radarr && /^series\/\d+$/.test(path) && method === 'GET') return json(sonarrSeries.find((m) => `series/${m.id}` === path));
    if (!radarr && /^series\/\d+$/.test(path) && method === 'PUT') return json(body, 202);
    return new Response(null, { status: 404 });
  }
  throw new Error('network disabled in tests');
};

let env: TestEnv;
let admin: string;
let viewer: { id: number; cookie: string };
beforeEach(async () => {
  tmdbUp = true;
  seerrAsked = [];
  seerrRequestsList = [];
  arrCalls = [];
  radarrMovies = [];
  sonarrSeries = [];
  radarrRefuses = null;
  sonarrFinds = [];
  queue = [];
  sonarrEpisodes = [];
  seerrRequestGone = false;
  env = await createTestEnv({ fetchImpl: fake, tmdbKey: 'abcdef0123456789abcdef0123456789' });
  admin = await setupAdmin(env.app, 'justin');
  viewer = await createUser(env.app, admin, 'viewer');
  const put = (url: string, payload: Record<string, unknown>) => env.app.inject({ method: 'PUT', url, headers: { cookie: admin }, payload });
  expect((await put('/api/admin/seerr', { url: 'http://seerr.local:5055', apiKey: SEERR_KEY })).statusCode).toBe(200);
  expect((await put('/api/admin/arr/radarr', { url: 'http://arr.local:7878', apiKey: RADARR_KEY })).statusCode).toBe(200);
  expect((await put('/api/admin/arr/sonarr', { url: 'http://arr.local:8989', apiKey: SONARR_KEY })).statusCode).toBe(200);
  seerrAsked = [];
  arrCalls = [];
});
afterEach(async () => env.cleanup());

const req = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, cookie = admin, payload?: unknown) => env.app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
const vidalune = (extra: Record<string, unknown> = {}) =>
  req('PUT', '/api/admin/requests', admin, {
    via: 'vidalune',
    autoApprove: false,
    radarr: { qualityProfileId: 4, rootFolder: '/movies' },
    sonarr: { qualityProfileId: 6, rootFolder: '/tv' },
    ...extra,
  });

describe('requests without Seerr', () => {
  it('lets only administrators choose, with only profiles and folders Radarr/Sonarr have', async () => {
    expect((await req('GET', '/api/admin/requests', viewer.cookie)).statusCode).toBe(403);
    expect((await req('PUT', '/api/admin/requests', viewer.cookie, { via: 'vidalune', autoApprove: true })).statusCode).toBe(403);
    expect((await req('GET', '/api/admin/requests/radarr/options', viewer.cookie)).statusCode).toBe(403);
    // A new server starts on Vidalune, but requests go to Seerr until Radarr or Sonarr has a profile and folder.
    expect((await req('GET', '/api/admin/requests')).json()).toMatchObject({ via: 'vidalune', autoApprove: false, seerr: true, radarr: { connected: true, ready: false } });
    expect((await req('GET', '/api/seerr', viewer.cookie)).json().via).toEqual({ movie: 'seerr', tv: 'seerr' });
    expect((await req('GET', '/api/admin/requests/radarr/options')).json()).toEqual({ profiles: [{ id: 4, name: 'HD-1080p' }, { id: 6, name: 'Ultra-HD' }], folders: [{ path: '/movies', freeSpace: 1e12 }] });
    // Not without a profile and folder; not with ones Radarr does not have; nothing extra.
    expect((await req('PUT', '/api/admin/requests', admin, { via: 'vidalune', autoApprove: false })).statusCode).toBe(400);
    expect((await vidalune({ radarr: { qualityProfileId: 99, rootFolder: '/movies' } })).statusCode).toBe(400);
    expect((await vidalune({ radarr: { qualityProfileId: 4, rootFolder: '/elsewhere' } })).statusCode).toBe(400);
    expect((await vidalune({ extra: true })).statusCode).toBe(400);
    expect((await req('GET', '/api/admin/requests')).json().via).toBe('vidalune');
    const ok = await vidalune();
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ via: 'vidalune', radarr: { qualityProfileId: 4, rootFolder: '/movies', ready: true }, sonarr: { ready: true }, imported: 0 });
    expect(ok.body).not.toContain(RADARR_KEY);
  });

  it('keeps a request until an administrator approves it, then Radarr fetches it', async () => {
    await vidalune();
    seerrAsked = [];
    const made = await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 });
    expect(made.statusCode).toBe(200);
    expect(made.json()).toMatchObject({ title: 'The Matrix', state: 'requested', via: 'vidalune' });
    // Seerr is not asked to request it, and Radarr gets nothing yet.
    expect(seerrAsked.filter((c) => c.startsWith('POST'))).toEqual([]);
    expect(arrCalls.filter((c) => c.method === 'POST')).toEqual([]);
    // Asked again: already requested.
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).statusCode).toBe(409);
    // The title page says so.
    expect((await req('GET', '/api/seerr/movie/603', viewer.cookie)).json().state).toBe('requested');
    // A viewer cannot approve.
    expect((await req('POST', `/api/admin/seerr/requests/${made.json().id}/approve`, viewer.cookie)).statusCode).toBe(403);

    const approved = await req('POST', `/api/admin/seerr/requests/${made.json().id}/approve`);
    expect(approved.statusCode).toBe(200);
    expect(approved.json().state).toBe('approved');
    const added = arrCalls.find((c) => c.method === 'POST' && c.path === 'movie');
    expect(added?.body).toMatchObject({ tmdbId: 603, title: 'The Matrix', year: 1999, qualityProfileId: 4, rootFolderPath: '/movies', monitored: true, addOptions: { searchForMovie: true } });
    // Not sent twice.
    expect((await req('POST', `/api/admin/seerr/requests/${made.json().id}/approve`)).statusCode).toBe(409);

    // While Radarr fetches it: being added, with how far it is.
    queue = [{ movieId: 31, size: 1000, sizeleft: 250, status: 'downloading', estimatedCompletionTime: '2030-01-01T00:00:00Z' }];
    env.ctx.db.update(seerrRequests).set({ updatedAt: 0 }).run();
    const mine = (await req('GET', '/api/seerr/requests', viewer.cookie)).json();
    expect(mine[0]).toMatchObject({ state: 'processing', download: { fraction: 0.75, status: 'downloading', items: 1 } });
    expect((await req('GET', '/api/seerr/movie/603/download', viewer.cookie)).json().download).toMatchObject({ fraction: 0.75 });
  });

  it('lets an administrator choose another quality profile or folder when approving one request', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    const url = `/api/admin/seerr/requests/${made.id}`;
    // Only what Radarr has, only when approving, and nothing else in the body.
    expect((await req('POST', `${url}/approve`, admin, { qualityProfileId: 99 })).statusCode).toBe(400);
    expect((await req('POST', `${url}/approve`, admin, { rootFolder: '/elsewhere' })).statusCode).toBe(400);
    expect((await req('POST', `${url}/approve`, admin, { qualityProfileId: 'x' })).statusCode).toBe(400);
    expect((await req('POST', `${url}/decline`, admin, { qualityProfileId: 6 })).statusCode).toBe(400);
    expect((await req('GET', '/api/seerr/requests', viewer.cookie)).json()[0].state).toBe('requested');
    expect(arrCalls.filter((c) => c.method === 'POST')).toEqual([]);

    const approved = await req('POST', `${url}/approve`, admin, { qualityProfileId: 6 });
    expect(approved.statusCode).toBe(200);
    const added = arrCalls.find((c) => c.method === 'POST' && c.path === 'movie');
    // The chosen profile for this one; the usual folder because none was chosen.
    expect(added?.body).toMatchObject({ tmdbId: 603, qualityProfileId: 6, rootFolderPath: '/movies' });
    // The usual settings did not change.
    expect(env.ctx.settings.get().requests.radarr).toEqual({ qualityProfileId: 4, rootFolder: '/movies' });
  });

  it('lets an administrator set how many requests an account may make per hour', async () => {
    await vidalune();
    const user = (body: Record<string, unknown>, cookie = admin) => req('PUT', `/api/users/${viewer.id}`, cookie, body);
    // Only administrators, only whole numbers up to 1000 (or null for the usual limit).
    expect((await user({ requestLimit: 5 }, viewer.cookie)).statusCode).toBe(403);
    expect((await user({ requestLimit: -1 })).statusCode).toBe(400);
    expect((await user({ requestLimit: 2.5 })).statusCode).toBe(400);
    expect((await user({ requestLimit: 1001 })).statusCode).toBe(400);
    const set = await user({ requestLimit: 1 });
    expect(set.json().requestLimit).toBe(1);
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).statusCode).toBe(200);
    // One an hour: the next is refused before anything is looked up.
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 604 })).statusCode).toBe(429);
    // No limit (0): asked again, it is only refused because it was requested already.
    await user({ requestLimit: 0 });
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).statusCode).toBe(409);
    // Back to the usual limit, and the audit log says what changed.
    expect((await user({ requestLimit: null })).json().requestLimit).toBeNull();
    const audit = (await req('GET', '/api/admin/audit?limit=20')).json();
    expect(JSON.stringify(audit)).toContain('requests per hour: 1');
  });

  it('sends an administrator’s show request straight to Sonarr with only the chosen seasons', async () => {
    await vidalune();
    const made = await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [2, 3] });
    expect(made.json()).toMatchObject({ state: 'approved', seasons: [2, 3] });
    const added = arrCalls.find((c) => c.method === 'POST' && c.path === 'series');
    expect(added?.body).toMatchObject({
      tvdbId: 121361,
      qualityProfileId: 6,
      rootFolderPath: '/tv',
      seasons: [
        { seasonNumber: 1, monitored: false },
        { seasonNumber: 2, monitored: true },
        { seasonNumber: 3, monitored: true },
      ],
      addOptions: { searchForMissingEpisodes: true },
    });
    // Seasons asked for are being added (not open any more); season 1 is open.
    const page = (await req('GET', '/api/seerr/tv/1399', admin)).json();
    expect(page.seasons.map((s: { seasonNumber: number; state: string | null }) => [s.seasonNumber, s.state])).toEqual([
      [1, null],
      [2, 'processing'],
      [3, 'processing'],
    ]);
    // Season 1 later: Sonarr has the show, so it is followed there too (the others stay looked for).
    arrCalls = [];
    expect((await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [1] })).json().state).toBe('approved');
    const put = arrCalls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe('series/9');
    expect((put?.body as { seasons: Array<{ seasonNumber: number; monitored: boolean }> }).seasons.filter((s) => s.monitored).map((s) => s.seasonNumber)).toEqual([1, 2, 3]);
    expect(arrCalls.find((c) => c.path === 'command')?.body).toEqual({ name: 'SeriesSearch', seriesId: 9 });
  });

  it('follows a show TMDB has no TVDB id of by the id it was sent to Sonarr with', async () => {
    await vidalune();
    sonarrFinds = [{ title: 'A Trial', year: 2026, tvdbId: 470001 }];
    const made = await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 2500, seasons: [1] });
    expect(made.json().state).toBe('approved');
    expect(arrCalls.find((c) => c.method === 'POST' && c.path === 'series')?.body).toMatchObject({ tvdbId: 470001 });
    expect(env.ctx.db.select().from(seerrRequests).get()?.tvdbId).toBe(470001);
    queue = [{ seriesId: 9, seasonNumber: 1, size: 1000, sizeleft: 400, status: 'downloading' }];
    arrCalls = [];
    env.ctx.db.update(seerrRequests).set({ updatedAt: 0 }).run();
    expect((await req('GET', '/api/seerr/requests')).json()[0]).toMatchObject({ state: 'processing', download: { fraction: 0.6, seasons: [1] } });
    expect((await req('GET', '/api/seerr/tv/2500/download')).json().download).toMatchObject({ fraction: 0.6 });
    // The id was kept: Sonarr is not searched again.
    expect(arrCalls.filter((c) => c.path.startsWith('series/lookup'))).toEqual([]);
  });

  it('finds the TVDB id of a show requested before it was kept, once', async () => {
    await vidalune();
    sonarrSeries = [{ id: 9, title: 'A Trial', tvdbId: 470001, tmdbId: 0, monitored: true, seasons: [{ seasonNumber: 1, monitored: true }] }];
    queue = [{ seriesId: 9, seasonNumber: 1, size: 1000, sizeleft: 400, status: 'downloading' }];
    const userId = env.ctx.db.select().from(users).get()!.id;
    env.ctx.db.insert(seerrRequests).values({ userId, via: 'vidalune', mediaType: 'tv', tmdbId: 2500, title: 'A Trial', seasons: '[1]', state: 'processing' }).run();
    const lookups = () => arrCalls.filter((c) => c.path.startsWith('series/lookup')).length;
    // Nobody knows it: no progress, and it is not looked up again at every look.
    expect(await env.ctx.requests.record('tv', 2500)).toMatchObject({ state: 'processing', download: null });
    expect(await env.ctx.requests.record('tv', 2500)).toMatchObject({ download: null });
    expect(lookups()).toBe(1);
    // An hour later Sonarr finds it.
    sonarrFinds = [{ title: 'A Trial', year: 2026, tvdbId: 470001 }];
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 61 * 60_000);
    try {
      expect(await env.ctx.requests.record('tv', 2500)).toMatchObject({ download: { fraction: 0.6 } });
      expect(await env.ctx.requests.record('tv', 2500)).toMatchObject({ download: { fraction: 0.6 } });
    } finally {
      vi.restoreAllMocks();
    }
    expect(lookups()).toBe(2);
    expect(env.ctx.db.select().from(seerrRequests).get()?.tvdbId).toBe(470001);
  });

  it('marks a request Radarr refuses as failed, with why, and can try again', async () => {
    await vidalune({ autoApprove: true });
    expect((await req('GET', '/api/seerr', viewer.cookie)).json()).toMatchObject({ via: { movie: 'vidalune', tv: 'vidalune' }, instant: true });
    radarrRefuses = 'Path does not exist';
    const made = await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 });
    expect(made.statusCode).toBe(200);
    expect(made.json().state).toBe('failed');
    const all = (await req('GET', '/api/admin/seerr/requests')).json();
    expect(all[0]).toMatchObject({ state: 'failed', user: 'viewer' });
    expect(env.ctx.db.select().from(seerrRequests).get()?.error).toMatch(/Path does not exist/);
    radarrRefuses = null;
    const again = await req('POST', `/api/admin/seerr/requests/${made.json().id}/approve`);
    expect(again.json().state).toBe('approved');
  });

  it('stops the download and takes a movie out of Radarr when its request is cancelled', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', admin, { mediaType: 'movie', tmdbId: 603 })).json();
    expect(made.state).toBe('approved');
    queue = [{ id: 501, movieId: 31, size: 1000, sizeleft: 600, status: 'downloading' }, { id: 502, movieId: 77, size: 1000, sizeleft: 600, status: 'downloading' }];
    arrCalls = [];
    expect((await req('DELETE', `/api/admin/seerr/requests/${made.id}`)).json()).toEqual({ ok: true, inSeerr: false, downloads: 1, stopFailed: false });
    const changes = arrCalls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
    // Only this movie's download, out of the download client and not blocklisted; nothing on disk, so out of Radarr.
    expect(changes).toEqual(['DELETE queue/501?removeFromClient=true&blocklist=false', 'DELETE movie/31?deleteFiles=false&addImportExclusion=false']);
  });

  it('stops only the cancelled seasons of a show while another request still wants the rest', async () => {
    await vidalune();
    const first = (await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [2] })).json();
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'tv', tmdbId: 1399, seasons: [3] })).statusCode).toBe(200);
    sonarrSeries[0]!.seasons = [
      { seasonNumber: 1, monitored: false },
      { seasonNumber: 2, monitored: true },
      { seasonNumber: 3, monitored: true },
    ];
    sonarrEpisodes = [
      { id: 21, seasonNumber: 2, episodeNumber: 1, monitored: true, hasFile: true },
      { id: 22, seasonNumber: 2, episodeNumber: 2, monitored: true, hasFile: false },
      { id: 31, seasonNumber: 3, episodeNumber: 1, monitored: true, hasFile: false },
    ];
    queue = [
      { id: 601, seriesId: 9, episode: { seasonNumber: 2, episodeNumber: 2 }, size: 10, sizeleft: 5, status: 'downloading' },
      { id: 602, seriesId: 9, episode: { seasonNumber: 3, episodeNumber: 1 }, size: 10, sizeleft: 5, status: 'downloading' },
    ];
    arrCalls = [];
    expect((await req('DELETE', `/api/admin/seerr/requests/${first.id}`)).json()).toMatchObject({ downloads: 1, stopFailed: false });
    const changes = arrCalls.filter((c) => c.method !== 'GET');
    expect(changes.map((c) => `${c.method} ${c.path}`)).toEqual(['DELETE queue/601?removeFromClient=true&blocklist=false', 'PUT episode/monitor', 'PUT series/9']);
    expect(changes[1]!.body).toEqual({ episodeIds: [22], monitored: false });
    const seasons = (changes[2]!.body as { seasons: Array<{ seasonNumber: number; monitored: boolean }> }).seasons;
    expect(seasons.filter((x) => x.monitored).map((x) => x.seasonNumber)).toEqual([3]);
  });

  it('still cancels when Radarr cannot be reached, and says the download was not stopped', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', admin, { mediaType: 'movie', tmdbId: 603 })).json();
    env.ctx.settings.update({ radarr: { ...env.ctx.settings.get().radarr, apiKey: 'wrong' } });
    const res = (await req('DELETE', `/api/admin/seerr/requests/${made.id}`)).json();
    expect(res).toMatchObject({ ok: true, stopFailed: true });
    expect(env.ctx.db.select().from(seerrRequests).all()).toEqual([]);
  });

  it('declines and cancels without touching Radarr', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect((await req('POST', `/api/admin/seerr/requests/${made.id}/decline`)).json().state).toBe('declined');
    // Declined: it can be asked for again.
    const again = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect(again.state).toBe('requested');
    expect((await req('DELETE', `/api/admin/seerr/requests/${again.id}`)).json()).toEqual({ ok: true, inSeerr: false, downloads: 0, stopFailed: false });
    expect(arrCalls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(seerrAsked.filter((c) => c.startsWith('DELETE'))).toEqual([]);
  });

  it('takes over the requests made through Seerr, and falls back to Seerr when switched back', async () => {
    const before = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'tv', tmdbId: 1399, seasons: [2] })).json();
    expect(before.via).toBe('seerr');
    expect(seerrAsked).toContain('POST /request');
    const switched = await vidalune();
    expect(switched.json().imported).toBe(1);
    const row = env.ctx.db.select().from(seerrRequests).get()!;
    expect(row).toMatchObject({ via: 'vidalune', seerrId: 77, state: 'requested', seasons: '[2]' });
    // Approving it now goes to Sonarr, not to Seerr.
    seerrAsked = [];
    expect((await req('POST', `/api/admin/seerr/requests/${row.id}/approve`)).json().state).toBe('approved');
    expect(seerrAsked.filter((c) => c.startsWith('POST'))).toEqual([]);
    expect(arrCalls.find((c) => c.method === 'POST' && c.path === 'series')).toBeTruthy();

    // Back to Seerr: new requests go there again.
    expect((await req('PUT', '/api/admin/requests', admin, { via: 'seerr', autoApprove: false })).statusCode).toBe(200);
    seerrAsked = [];
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json().via).toBe('seerr');
    expect(seerrAsked).toContain('POST /request');
  });

  it('lets the next season be requested after taking over a request whose seasons Seerr no longer says', async () => {
    expect((await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [1] })).json().via).toBe('seerr');
    // Seerr no longer has that request (cleaned up there): the seasons asked for here are kept.
    seerrRequestGone = true;
    expect((await vidalune()).json().imported).toBe(1);
    const row = env.ctx.db.select().from(seerrRequests).get()!;
    expect(row.seasons).toBe('[1]');
    const states = async () => (await req('GET', '/api/seerr/tv/1399', admin)).json().seasons.map((s: { state: string | null }) => s.state);
    expect(await states()).toEqual(['requested', null, null]);
    // A request from before that never said its seasons does not hold up the others.
    env.ctx.db.update(seerrRequests).set({ seasons: null }).where(eq(seerrRequests.id, row.id)).run();
    env.ctx.discover.forget();
    expect(await states()).toEqual([null, null, null]);
    const next = await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [2] });
    expect(next.statusCode).toBe(200);
    expect(next.json()).toMatchObject({ state: 'approved', seasons: [2] });
  });

  it('uses Seerr when Radarr is disconnected, and is off without either', async () => {
    await vidalune();
    await req('PUT', '/api/admin/arr/radarr', admin, { url: '' });
    seerrAsked = [];
    // The screens learn who takes each kind, to name it.
    expect((await req('GET', '/api/seerr', viewer.cookie)).json().via).toEqual({ movie: 'seerr', tv: 'vidalune' });
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json().via).toBe('seerr');
    // Seerr off too: a show still goes to Sonarr; a movie has nobody.
    await req('PUT', '/api/admin/seerr', admin, { url: '' });
    expect((await req('GET', '/api/seerr', viewer.cookie)).json()).toMatchObject({ enabled: true, via: { movie: null, tv: 'vidalune' } });
    expect((await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [1] })).json().via).toBe('vidalune');
    expect((await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).statusCode).toBe(409);
    await req('PUT', '/api/admin/arr/sonarr', admin, { url: '' });
    expect((await req('GET', '/api/seerr', viewer.cookie)).json().enabled).toBe(false);
  });

  it('shows the catalog from Seerr while TMDB cannot be asked', async () => {
    tmdbUp = false;
    const row = await req('GET', '/api/seerr/discover?row=trending', viewer.cookie);
    expect(row.statusCode).toBe(200);
    expect(row.json().results[0]).toMatchObject({ tmdbId: 604, title: 'From Seerr' });
  });

  const movieHere = (tmdbId: number, title: string) => {
    const lib = env.ctx.db.insert(libraries).values({ name: 'Movies', type: 'movies', path: env.mediaDir }).returning().get();
    const m = env.ctx.db.insert(movies).values({ libraryId: lib.id, groupKey: title, title, sortTitle: title.toLowerCase(), parsedTitle: title, tmdbId }).returning().get();
    env.ctx.db.insert(mediaFiles).values({ libraryId: lib.id, movieId: m.id, path: `${env.mediaDir}/${title}.mkv`, size: 1, mtimeMs: 1 }).run();
    return m;
  };

  it('tells whoever asked, once, when it is on the server', async () => {
    await vidalune({ autoApprove: true });
    await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 });
    expect((await req('GET', '/api/notices', viewer.cookie)).json()).toEqual({ items: [], unread: 0 });
    const m = movieHere(603, 'The Matrix');
    // Nobody looks at a list: the round after a scan (or every quarter of an hour) finds it.
    await env.ctx.requests.sweep();
    const mine = (await req('GET', '/api/notices', viewer.cookie)).json();
    expect(mine.unread).toBe(1);
    expect(mine.items).toEqual([expect.objectContaining({ kind: 'requestAvailable', title: 'The Matrix', mediaType: 'movie', tmdbId: 603, local: { type: 'movie', id: m.id }, read: false })]);
    expect(env.ctx.db.select().from(seerrRequests).get()!.state).toBe('available');
    // Not twice, also not through the list of requests.
    await env.ctx.requests.sweep();
    env.ctx.db.update(seerrRequests).set({ updatedAt: 0 }).run();
    await req('GET', '/api/seerr/requests', viewer.cookie);
    expect((await req('GET', '/api/notices', viewer.cookie)).json().items).toHaveLength(1);
    // Someone else sees none of it; reading clears the count.
    expect((await req('GET', '/api/notices', admin)).json().items).toEqual([]);
    expect((await req('POST', '/api/notices/read', viewer.cookie, { extra: 1 })).statusCode).toBe(400);
    expect((await req('POST', '/api/notices/read', viewer.cookie, {})).statusCode).toBe(200);
    expect((await req('GET', '/api/notices', viewer.cookie)).json()).toMatchObject({ unread: 0, items: [{ read: true }] });
    expect((await env.app.inject({ url: '/api/notices' })).statusCode).toBe(401);
  });

  it('says in the message which seasons of a show came', async () => {
    const row = (seasons: string | null, tmdbId: number) =>
      env.ctx.db.insert(seerrRequests).values({ userId: viewer.id, via: 'vidalune', mediaType: 'tv', tmdbId, title: 'The Good Doctor', posterPath: null, seasons, state: 'approved' }).returning().get();
    env.ctx.requests.settle(row('[3,2]', 71712), 'available');
    env.ctx.requests.settle(row(null, 71713), 'available');
    const items = (await req('GET', '/api/notices', viewer.cookie)).json().items;
    expect(items.map((n: { tmdbId: number; seasons: number[] | null }) => [n.tmdbId, n.seasons])).toEqual([
      [71713, null],
      [71712, [2, 3]],
    ]);
  });

  it('tells whoever asked through the list as well, when it arrived while they looked', async () => {
    await vidalune({ autoApprove: true });
    await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 });
    movieHere(603, 'The Matrix');
    env.ctx.db.update(seerrRequests).set({ updatedAt: 0 }).run();
    expect((await req('GET', '/api/seerr/requests', viewer.cookie)).json()[0].state).toBe('available');
    expect((await req('GET', '/api/notices', viewer.cookie)).json().unread).toBe(1);
  });

  it('lets an administrator say why a request is declined, which whoever asked sees', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect((await req('POST', `/api/admin/seerr/requests/${made.id}/decline`, admin, { reason: 'x'.repeat(301) })).statusCode).toBe(400);
    expect((await req('POST', `/api/admin/seerr/requests/${made.id}/decline`, admin, { reason: 'ok', other: 1 })).statusCode).toBe(400);
    const declined = await req('POST', `/api/admin/seerr/requests/${made.id}/decline`, admin, { reason: '  Not on any service  ' });
    expect(declined.json()).toMatchObject({ state: 'declined', declineReason: 'Not on any service' });
    expect((await req('GET', '/api/seerr/requests', viewer.cookie)).json()[0]).toMatchObject({ state: 'declined', declineReason: 'Not on any service' });
    expect((await req('GET', '/api/notices', viewer.cookie)).json().items).toEqual([expect.objectContaining({ kind: 'requestDeclined', title: 'The Matrix', reason: 'Not on any service', local: null })]);
    // Without a reason it may be declined too.
    const next = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect((await req('POST', `/api/admin/seerr/requests/${next.id}/decline`)).json()).toMatchObject({ state: 'declined', declineReason: null });
    expect((await req('GET', '/api/notices', viewer.cookie)).json().items[0]).toMatchObject({ kind: 'requestDeclined', reason: null });
  });

  it('tells administrators about a request that waits for them, not about one approved straight away', async () => {
    await vidalune();
    await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 });
    const bell = (await req('GET', '/api/admin/notifications')).json();
    expect(bell.items).toEqual([expect.objectContaining({ event: 'requestNew', title: 'New request: The Matrix (1999)', body: 'viewer asked for it. Approve or decline it under Requests.' })]);
    await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [1] });
    expect((await req('GET', '/api/admin/notifications')).json().items).toHaveLength(1);
  });

  it('keeps Seerr for a server from before (with users), Vidalune for a new one', async () => {
    expect(env.ctx.settings.get().requests.via).toBe('vidalune');
    // The last statement of migration 0038, on a server that has users already.
    const sql = readFileSync(new URL('../drizzle/0038_request_notices.sql', import.meta.url), 'utf8').split('--> statement-breakpoint').map((x) => x.trim());
    env.ctx.db.delete(settings).where(eq(settings.key, 'requests')).run();
    env.ctx.db.run(sql[sql.length - 1]!);
    env.ctx.settings.update({});
    expect(env.ctx.settings.get().requests).toMatchObject({ via: 'seerr', radarr: { qualityProfileId: null } });
  });

  it('adds Japanese animation to Sonarr as anime, other shows as standard', async () => {
    await vidalune();
    await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1429, seasons: [1] });
    expect(arrCalls.find((c) => c.method === 'POST' && c.path === 'series')?.body).toMatchObject({ tvdbId: 267440, seriesType: 'anime' });
    arrCalls = [];
    await req('POST', '/api/seerr/requests', admin, { mediaType: 'tv', tmdbId: 1399, seasons: [1] });
    expect(arrCalls.find((c) => c.method === 'POST' && c.path === 'series')?.body).toMatchObject({ tvdbId: 121361, seriesType: 'standard' });
    // Animation from elsewhere, or a Japanese drama, is not anime.
    expect(isAnime({ genres: [{ id: 16, name: 'Animation' }], original_language: 'en', origin_country: ['US'] })).toBe(false);
    expect(isAnime({ genres: [{ id: 18, name: 'Drama' }], original_language: 'ja', origin_country: ['JP'] })).toBe(false);
    expect(isAnime({ genres: [{ id: 16, name: 'Animation' }], origin_country: ['JP'] })).toBe(true);
  });
});
