import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { libraries, movies } from '../src/db/schema.js';
import { fromTmdbItem, rowQuestion } from '../src/services/discover-catalog.js';

// Stand-ins for TMDB and Seerr. The catalog itself comes from TMDB; Seerr only says where requests stand.
const KEY = 'seerr-api-key-123456';
let tmdbAsked: string[];
let seerrAsked: string[];
let seerrUp: boolean;
let tmdbUp: boolean;
/** What Seerr's request list holds, newest first. */
let requests: Array<{ status: number; is4k?: boolean; media: { tmdbId: number; mediaType: string; status: number } }>;
/** Seerr's own record per title ("movie/603"). */
let records: Map<string, Record<string, unknown>>;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const fake = async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  if (u.host === 'api.themoviedb.org') {
    if (!tmdbUp) throw new Error('connect ECONNREFUSED');
    const params = new URLSearchParams(u.search);
    params.delete('api_key');
    tmdbAsked.push(`${u.pathname.replace('/3', '')}?${params.toString()}`);
    const p = u.pathname.replace('/3', '');
    if (p === '/trending/all/day')
      return json({
        page: Number(u.searchParams.get('page')),
        total_pages: 900,
        results: [
          { id: 550, media_type: 'movie', title: 'Already Here', release_date: '1999-10-15', poster_path: null, vote_average: 8.44 },
          { id: 1399, media_type: 'tv', name: 'A Show', first_air_date: '2011-04-17', poster_path: '/show.jpg' },
          { id: 17419, media_type: 'person', name: 'Somebody' },
        ],
      });
    if (p === '/discover/movie') return json({ page: 1, total_pages: 3, results: [{ id: 603, title: 'The Matrix', release_date: '1999-03-30', poster_path: '/matrix.jpg', overview: 'A hacker learns…' }] });
    if (p === '/discover/tv') return json({ page: 1, total_pages: 1, results: [{ id: 1400, name: 'Coming Soon', first_air_date: '2027-01-01', poster_path: null }] });
    if (p === '/search/multi') return json({ page: 1, total_pages: 1, results: [{ id: 603, media_type: 'movie', title: 'The Matrix', release_date: '1999-03-30' }, { id: 31, media_type: 'person', name: 'Tom' }] });
    if (p === '/movie/603/recommendations') return json({ page: 1, total_pages: 1, results: [{ id: 604, title: 'The Matrix Reloaded', release_date: '2003-05-15', poster_path: '/r.jpg' }] });
    if (p === '/movie/603')
      return json({
        id: 603,
        title: 'The Matrix',
        release_date: '1999-03-30',
        overview: 'A hacker learns…',
        poster_path: '/matrix.jpg',
        backdrop_path: '/bg.jpg',
        tagline: 'Free your mind',
        runtime: 136,
        vote_average: 8.2,
        vote_count: 25000,
        genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
        credits: { cast: [{ id: 6384, name: 'Keanu Reeves', character: 'Neo', profile_path: '/k.jpg' }] },
      });
    if (p === '/tv/1399')
      return json({
        id: 1399,
        name: 'A Show',
        first_air_date: '2011-04-17',
        overview: 'Families fight…',
        poster_path: '/show.jpg',
        genres: [{ name: 'Drama' }],
        seasons: [
          { season_number: 0, episode_count: 5, name: 'Specials' },
          { season_number: 1, episode_count: 10, name: 'Season 1' },
          { season_number: 2, episode_count: 10, name: 'Season 2' },
        ],
      });
    return json({ status_message: 'The resource you requested could not be found.' }, 404);
  }
  if (u.host === 'seerr.local:5055') {
    if (!seerrUp) throw new Error('connect ECONNREFUSED');
    const path = u.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    seerrAsked.push(`${method} ${path}${u.search}`);
    if (path === '/status') return json({ version: '3.0.0' });
    if (path === '/request' && method === 'GET') {
      if (u.searchParams.get('take') === '1') return json({ results: [] });
      const skip = Number(u.searchParams.get('skip'));
      return json({ pageInfo: { pages: 1 }, results: requests.slice(skip, skip + 100) });
    }
    if (path === '/request' && method === 'POST') {
      const body = JSON.parse(String(init!.body));
      requests.unshift({ status: 1, media: { tmdbId: body.mediaId, mediaType: body.mediaType, status: 2 } });
      return json({ id: 100 + requests.length, status: 1, media: { status: 2 } }, 201);
    }
    const r = /^\/(movie|tv)\/(\d+)$/.exec(path);
    if (r) return json({ id: Number(r[2]), ...(records.has(`${r[1]}/${r[2]}`) ? { mediaInfo: records.get(`${r[1]}/${r[2]}`) } : {}) });
    return json({ message: 'Not found' }, 404);
  }
  throw new Error('network disabled in tests');
};

let env: TestEnv;
let admin: string;
beforeEach(async () => {
  tmdbAsked = [];
  seerrAsked = [];
  seerrUp = true;
  tmdbUp = true;
  requests = [];
  records = new Map();
  env = await createTestEnv({ fetchImpl: fake, tmdbKey: 'abcdef0123456789abcdef0123456789' });
  admin = await setupAdmin(env.app, 'justin');
  await env.app.inject({ method: 'PUT', url: '/api/admin/seerr', headers: { cookie: admin }, payload: { url: 'http://seerr.local:5055', apiKey: KEY } });
  seerrAsked = [];
});
afterEach(async () => env.cleanup());

const get = (url: string, cookie = admin) => env.app.inject({ url, headers: { cookie } });

describe('catalog straight from TMDB', () => {
  it('reads TMDB list items and asks for the same rows Seerr showed', () => {
    expect(fromTmdbItem({ id: 603, media_type: 'movie', title: 'The Matrix', release_date: '1999-03-30', vote_average: 8.26, poster_path: '/m.jpg', overview: 'x' })).toEqual({ mediaType: 'movie', tmdbId: 603, title: 'The Matrix', year: 1999, rating: 8.3, overview: 'x', posterPath: '/m.jpg' });
    // Discover lists leave out the type: the row says it.
    expect(fromTmdbItem({ id: 1400, name: 'Coming Soon', first_air_date: '2027-01-01' }, 'tv')).toMatchObject({ mediaType: 'tv', title: 'Coming Soon', year: 2027, posterPath: null });
    expect(fromTmdbItem({ id: 31, media_type: 'person', name: 'Tom' })).toBeNull();
    expect(fromTmdbItem({ id: 'x', media_type: 'movie' })).toBeNull();
    expect(rowQuestion({ kind: 'trending' }, 2, 'nl-NL')).toEqual({ path: '/trending/all/day', params: { page: 2, language: 'nl-NL' } });
    expect(rowQuestion({ kind: 'movies', genre: 28 }, 1, 'en-US')).toEqual({ path: '/discover/movie', params: { page: 1, language: 'en-US', sort_by: 'popularity.desc', include_adult: 'false', with_genres: 28 } });
    expect(rowQuestion({ kind: 'tv' }, 1, 'en-US').params).not.toHaveProperty('with_genres');
    expect(rowQuestion({ kind: 'upcomingMovies' }, 1, 'en-US').params['primary_release_date.gte']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(rowQuestion({ kind: 'upcomingTv' }, 1, 'en-US')).toMatchObject({ path: '/discover/tv', params: { 'first_air_date.gte': expect.stringMatching(/^\d{4}-/) } });
  });

  it('shows the rows from TMDB, with what is here and where requests stand from Seerr', async () => {
    const lib = env.ctx.db.insert(libraries).values({ name: 'Movies', type: 'movies', path: env.mediaDir }).returning().get();
    const here = env.ctx.db.insert(movies).values({ libraryId: lib.id, groupKey: 'already-here', title: 'Already Here', sortTitle: 'already here', parsedTitle: 'Already Here', tmdbId: 550 }).returning().get();
    requests = [
      { status: 1, is4k: true, media: { tmdbId: 1399, mediaType: 'tv', status: 2 } },
      { status: 2, media: { tmdbId: 1399, mediaType: 'tv', status: 3 } },
      { status: 1, media: { tmdbId: 1399, mediaType: 'tv', status: 2 } },
    ];
    const row = await get('/api/seerr/discover?row=trending&page=2');
    expect(row.statusCode).toBe(200);
    expect(row.json()).toEqual({
      page: 2,
      totalPages: 20,
      results: [
        { mediaType: 'movie', tmdbId: 550, title: 'Already Here', year: 1999, rating: 8.4, overview: '', posterPath: null, state: null, inLibrary: true, local: { type: 'movie', id: here.id } },
        // The latest request that is not 4K says where it stands.
        { mediaType: 'tv', tmdbId: 1399, title: 'A Show', year: 2011, overview: '', posterPath: '/show.jpg', state: 'processing', inLibrary: false, local: null },
      ],
    });
    // TMDB gave the row; Seerr was only asked where requests stand, never for the row itself.
    expect(tmdbAsked).toEqual(['/trending/all/day?page=2&language=en-US']);
    expect(seerrAsked.every((a) => a.startsWith('GET /request?'))).toBe(true);

    // A genre and coming soon: TMDB's discover lists, with the row's type.
    expect((await get('/api/seerr/discover?row=movies&genre=28')).json().results[0]).toMatchObject({ mediaType: 'movie', tmdbId: 603, title: 'The Matrix' });
    expect(tmdbAsked[1]).toBe('/discover/movie?page=1&language=en-US&sort_by=popularity.desc&include_adult=false&with_genres=28');
    expect((await get('/api/seerr/discover?row=upcomingTv')).json().results[0]).toMatchObject({ mediaType: 'tv', tmdbId: 1400 });
    expect(tmdbAsked[2]).toMatch(/^\/discover\/tv\?.*first_air_date\.gte=\d{4}-\d{2}-\d{2}/);
  });

  it('keeps rows a while, but shows a new request at once', async () => {
    const viewer = await createUser(env.app, admin, 'viewer');
    const state = async () => (await get('/api/seerr/discover?row=trending', viewer.cookie)).json().results.find((x: { tmdbId: number }) => x.tmdbId === 1399).state;
    expect(await state()).toBeNull();
    expect(await state()).toBeNull();
    expect(tmdbAsked.filter((a) => a.startsWith('/trending'))).toHaveLength(1);
    const made = await env.app.inject({ method: 'POST', url: '/api/seerr/requests', headers: { cookie: viewer.cookie }, payload: { mediaType: 'tv', tmdbId: 1399, seasons: [1] } });
    expect(made.statusCode).toBe(200);
    // The title and poster of the request came from TMDB too.
    expect(made.json()).toMatchObject({ title: 'A Show', posterPath: '/show.jpg', state: 'requested' });
    expect(await state()).toBe('requested');
    expect(tmdbAsked.filter((a) => a.startsWith('/trending'))).toHaveLength(1);
  });

  it('opens a title page from TMDB, with each season and the progress from Seerr', async () => {
    records.set('tv/1399', { id: 900, status: 3, seasons: [{ seasonNumber: 1, status: 3 }], requests: [{ id: 101, status: 1, seasons: [{ seasonNumber: 2 }] }], downloadStatus: [{ size: 100, sizeLeft: 25, status: 'downloading', episode: { seasonNumber: 2 } }] });
    const show = (await get('/api/seerr/tv/1399')).json();
    expect(show).toMatchObject({ mediaType: 'tv', tmdbId: 1399, title: 'A Show', year: 2011, genres: ['Drama'], runtime: null, state: 'processing', inLibrary: false });
    expect(show.seasons).toEqual([
      { seasonNumber: 1, episodeCount: 10, name: 'Season 1', state: 'processing' },
      { seasonNumber: 2, episodeCount: 10, name: 'Season 2', state: 'requested' },
    ]);
    expect(show.download).toMatchObject({ fraction: 0.75, seasons: [2] });
    expect((await get('/api/seerr/tv/1399/open')).json()).toEqual({ open: false });

    const movie = (await get('/api/seerr/movie/603')).json();
    expect(movie).toMatchObject({ title: 'The Matrix', tagline: 'Free your mind', runtime: 136, rating: 8.2, backdropPath: '/bg.jpg', releaseDate: '1999-03-30', state: null, download: null });
    expect(movie.cast).toEqual([{ id: 6384, name: 'Keanu Reeves', character: 'Neo', profilePath: '/k.jpg' }]);
    expect(tmdbAsked).toContain('/movie/603?append_to_response=credits&language=en-US');

    // Seerr away: the page still opens, without where it stands.
    seerrUp = false;
    records.clear();
    const away = await get('/api/seerr/movie/603');
    expect(away.statusCode).toBe(200);
    expect(away.json()).toMatchObject({ title: 'The Matrix', state: null, download: null });
    expect((await get('/api/seerr/discover?row=trending')).statusCode).toBe(200);
  });

  it('searches and finds titles like it at TMDB; an unknown title is 404 and TMDB away is said', async () => {
    const found = (await get('/api/seerr/search?q=matrix')).json();
    expect(found.results).toEqual([{ mediaType: 'movie', tmdbId: 603, title: 'The Matrix', year: 1999, overview: '', posterPath: null, state: null, inLibrary: false, local: null }]);
    expect(tmdbAsked[0]).toBe('/search/multi?query=matrix&page=1&language=en-US&include_adult=false');
    expect((await get('/api/seerr/movie/603/recommendations')).json().results[0]).toMatchObject({ tmdbId: 604, title: 'The Matrix Reloaded' });
    expect((await get('/api/seerr/movie/999')).statusCode).toBe(404);
    // TMDB away (or vidalune.com not updated yet): Seerr's catalog stands in; both away is said.
    tmdbUp = false;
    seerrAsked = [];
    await get('/api/seerr/search?q=other');
    expect(seerrAsked.some((c) => c.startsWith('GET /search'))).toBe(true);
    seerrUp = false;
    const down = await get('/api/seerr/search?q=other2');
    expect(down.statusCode).toBe(502);
    expect(down.json().error).toMatch(/Could not reach Seerr/);
  }, 20_000);

  it('asks in the viewer’s language', async () => {
    const viewer = await createUser(env.app, admin, 'viewer');
    await env.app.inject({ method: 'PUT', url: '/api/account/language', headers: { cookie: viewer.cookie }, payload: { language: 'nl' } });
    await get('/api/seerr/discover?row=trending', viewer.cookie);
    expect(tmdbAsked.at(-1)).toBe('/trending/all/day?page=1&language=nl-NL');
  });
});
