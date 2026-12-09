import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { seerrRequests } from '../src/db/schema.js';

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
let queue: Array<Record<string, unknown>>;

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
    if (radarr && path === 'movie' && method === 'GET') return json(radarrMovies);
    if (radarr && path === 'movie' && method === 'POST') {
      if (radarrRefuses) return json([{ propertyName: 'RootFolderPath', errorMessage: radarrRefuses }], 400);
      radarrMovies.push({ id: 31, title: body.title, tmdbId: body.tmdbId, monitored: true });
      return json({ id: 31 }, 201);
    }
    if (radarr && /^movie\/\d+$/.test(path) && method === 'GET') return json(radarrMovies.find((m) => `movie/${m.id}` === path));
    if (radarr && /^movie\/\d+$/.test(path) && method === 'PUT') return json(body, 202);
    if (!radarr && path === 'series' && method === 'GET') return json(sonarrSeries);
    if (!radarr && path === 'series' && method === 'POST') {
      sonarrSeries.push({ id: 9, title: body.title, tvdbId: body.tvdbId, tmdbId: 1399, monitored: true, seasons: body.seasons });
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
  queue = [];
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
    // Seerr stays the default: nothing changes until an administrator chooses Vidalune.
    expect((await req('GET', '/api/admin/requests')).json()).toMatchObject({ via: 'seerr', autoApprove: false, seerr: true, radarr: { connected: true, ready: false } });
    expect((await req('GET', '/api/admin/requests/radarr/options')).json()).toEqual({ profiles: [{ id: 4, name: 'HD-1080p' }, { id: 6, name: 'Ultra-HD' }], folders: [{ path: '/movies', freeSpace: 1e12 }] });
    // Not without a profile and folder; not with ones Radarr does not have; nothing extra.
    expect((await req('PUT', '/api/admin/requests', admin, { via: 'vidalune', autoApprove: false })).statusCode).toBe(400);
    expect((await vidalune({ radarr: { qualityProfileId: 99, rootFolder: '/movies' } })).statusCode).toBe(400);
    expect((await vidalune({ radarr: { qualityProfileId: 4, rootFolder: '/elsewhere' } })).statusCode).toBe(400);
    expect((await vidalune({ extra: true })).statusCode).toBe(400);
    expect((await req('GET', '/api/admin/requests')).json().via).toBe('seerr');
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

  it('declines and cancels without touching Radarr', async () => {
    await vidalune();
    const made = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect((await req('POST', `/api/admin/seerr/requests/${made.id}/decline`)).json().state).toBe('declined');
    // Declined: it can be asked for again.
    const again = (await req('POST', '/api/seerr/requests', viewer.cookie, { mediaType: 'movie', tmdbId: 603 })).json();
    expect(again.state).toBe('requested');
    expect((await req('DELETE', `/api/admin/seerr/requests/${again.id}`)).json()).toEqual({ ok: true, inSeerr: false });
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
});
