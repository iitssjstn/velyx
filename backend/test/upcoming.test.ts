import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addLibrary, createTestEnv, rescan, setupAdmin, touch, type TestEnv } from './helpers.js';
import { createMockTmdb, type MockTmdb } from './tmdb-mock.js';
import { announcedSeasons } from '../src/services/metadata.js';
import { nextToAir, today } from '../src/services/upcoming.js';
import { upcomingEpisodes } from '../src/db/schema.js';

let env: TestEnv;
let tmdb: MockTmdb;
let admin: string;
let sonarr: { series: object[]; episodes: object[]; queue: object[]; down: boolean };

const KEY = 'a'.repeat(32);
const day = (offset: number) => today(new Date(Date.now() + offset * 86_400_000));

async function start() {
  tmdb = createMockTmdb();
  sonarr = { series: [{ id: 4, title: 'Breaking Bad', tvdbId: 81189, monitored: true }], episodes: [], queue: [], down: false };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.host !== 'arr.local:8989') return tmdb.fetch(String(input), init);
    if (url.pathname.endsWith('/system/status')) return Response.json({ version: '4.0.0' });
    if (sonarr.down) return new Response(null, { status: 500 });
    if (url.pathname.endsWith('/series')) return Response.json(sonarr.series);
    if (url.pathname.endsWith('/episode')) return Response.json(sonarr.episodes);
    if (url.pathname.endsWith('/queue')) return Response.json({ records: sonarr.queue });
    return new Response(null, { status: 404 });
  };
  env = await createTestEnv({ fetchImpl, tmdbKey: 'test-key' });
  admin = await setupAdmin(env.app);
}
afterEach(async () => {
  await env.cleanup();
});
const get = async (url: string) => (await env.app.inject({ url, headers: { cookie: admin } })).json();
const show = async () => get(`/api/shows/${(await get('/api/shows')).items[0].id}`);

describe('episodes that are not on the server yet', () => {
  it('lists the episodes of a season that TMDB has and the server does not, without counting them', async () => {
    await start();
    tmdb.seasons[1] = [
      { n: 1, air: '2008-01-20' },
      { n: 2, air: day(-3) },
      { n: 3, air: day(4), still: null },
    ];
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const s = await show();
    expect(s.seasons).toEqual([expect.objectContaining({ seasonNumber: 1, episodeCount: 1, missingCount: 2, totalCount: 3, announced: false })]);
    expect(s.episodeCount).toBe(1);
    const season = await get(`/api/shows/${s.id}/seasons/1`);
    expect(season.episodes.map((e: { episodeNumber: number }) => e.episodeNumber)).toEqual([1]);
    expect(season.upcoming).toEqual([
      expect.objectContaining({ episodeNumber: 2, title: 'Episode title 1x2', airDate: day(-3), stillPath: '/still-1-2.jpg' }),
      expect.objectContaining({ episodeNumber: 3, airDate: day(4), stillPath: null }),
    ]);
    // The next episode to air, with its number and title.
    expect(s.nextEpisode).toEqual({ seasonNumber: 1, episodeNumber: 3, title: 'Episode title 1x3', airDate: day(4) });
  });

  it('drops an episode from the list once its file arrives', async () => {
    await start();
    tmdb.seasons[1] = [1, 2, 3].map((n) => ({ n, air: '2008-01-20' }));
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    const lib = await addLibrary(env, admin, 'shows', 'tv');
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E02.mkv'));
    await rescan(env, lib.id);
    const s = await show();
    expect(s.seasons[0]).toMatchObject({ episodeCount: 2, missingCount: 1, totalCount: 3 });
    expect((await get(`/api/shows/${s.id}/seasons/1`)).upcoming.map((e: { episodeNumber: number }) => e.episodeNumber)).toEqual([3]);
  });

  it('shows a new season that is not here yet as its own season, with nothing to play', async () => {
    await start();
    tmdb.show = { status: 'Returning Series', nextAirDate: day(20), nextSeason: 2 };
    tmdb.seasons[2] = [
      { n: 1, air: day(20) },
      { n: 2, air: day(27) },
    ];
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const s = await show();
    expect(s.seasons.map((x: { seasonNumber: number }) => x.seasonNumber)).toEqual([1, 2]);
    expect(s.seasons[1]).toMatchObject({ id: null, announced: true, episodeCount: 0, totalCount: 2, airDate: day(20) });
    expect(s.nextEpisode).toMatchObject({ seasonNumber: 2, episodeNumber: 1, airDate: day(20) });
    const season = await get(`/api/shows/${s.id}/seasons/2`);
    expect(season).toMatchObject({ id: null, seasonNumber: 2, episodes: [] });
    expect(season.upcoming).toHaveLength(2);
    // A season TMDB says nothing about stays not found.
    expect((await env.app.inject({ url: `/api/shows/${s.id}/seasons/7`, headers: { cookie: admin } })).statusCode).toBe(404);
  });

  it('forgets the episodes of a season that is no longer announced', async () => {
    await start();
    tmdb.show = { status: 'Returning Series', nextAirDate: day(20), nextSeason: 2 };
    tmdb.seasons[2] = [{ n: 1, air: day(20) }];
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const id = (await get('/api/shows')).items[0].id;
    tmdb.show = { status: 'Ended', nextAirDate: null };
    await env.ctx.metadata.matchShow(id, true);
    expect(env.ctx.db.select().from(upcomingEpisodes).all().filter((e) => e.seasonNumber === 2)).toHaveLength(0);
    expect((await get(`/api/shows/${id}`)).seasons.map((x: { seasonNumber: number }) => x.seasonNumber)).toEqual([1]);
  });

  it('says where Sonarr is with the missing episodes, and nothing without Sonarr', async () => {
    await start();
    tmdb.seasons[1] = [1, 2, 3, 4].map((n) => ({ n, air: '2008-01-20' }));
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const id = (await get('/api/shows')).items[0].id;
    expect(await get(`/api/shows/${id}/seasons/1/fetching`)).toEqual({ episodes: [] });
    await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr', apiKey: KEY } });
    sonarr.episodes = [
      { id: 11, seasonNumber: 1, episodeNumber: 1, monitored: true, hasFile: true },
      { id: 12, seasonNumber: 1, episodeNumber: 2, monitored: true, hasFile: false },
      { id: 13, seasonNumber: 1, episodeNumber: 3, monitored: true, hasFile: false },
      { id: 14, seasonNumber: 1, episodeNumber: 4, monitored: false, hasFile: false },
    ];
    sonarr.queue = [{ seriesId: 4, episodeId: 12, size: 1000, sizeleft: 600, status: 'downloading' }];
    const res = await get(`/api/shows/${id}/seasons/1/fetching`);
    expect(res.episodes).toEqual([
      { episodeNumber: 2, state: 'fetching', download: expect.objectContaining({ fraction: 0.4, status: 'downloading' }) },
      { episodeNumber: 3, state: 'wanted' },
      { episodeNumber: 4, state: 'unmonitored' },
    ]);
  });

  it('keeps the page working when Sonarr does not answer', async () => {
    await start();
    tmdb.seasons[1] = [1, 2].map((n) => ({ n, air: '2008-01-20' }));
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const id = (await get('/api/shows')).items[0].id;
    await env.app.inject({ method: 'PUT', url: '/api/admin/arr/sonarr', headers: { cookie: admin }, payload: { url: 'http://arr.local:8989/sonarr', apiKey: KEY } });
    sonarr.down = true;
    const res = await env.app.inject({ url: `/api/shows/${id}/seasons/1/fetching`, headers: { cookie: admin } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ episodes: [] });
  });

  it('picks which seasons not on the server to list', () => {
    expect(announcedSeasons({ next_episode_to_air: { season_number: 3 } }, [1, 2])).toEqual([3]);
    expect(announcedSeasons({ next_episode_to_air: { season_number: 2 } }, [1, 2])).toEqual([]);
    // A new season that started airing and is newer than anything here.
    expect(announcedSeasons({ last_episode_to_air: { season_number: 4 } }, [1, 2])).toEqual([4]);
    // An old season that was never fetched is not listed.
    expect(announcedSeasons({ last_episode_to_air: { season_number: 1 } }, [2, 3])).toEqual([]);
    expect(announcedSeasons({ next_episode_to_air: { season_number: 0 } }, [1])).toEqual([]);
    expect(announcedSeasons({}, [])).toEqual([]);
    // With the season list of TMDB: every season that is not here, in order, specials left out.
    expect(announcedSeasons({ seasons: [0, 1, 2, 3, 7, 4].map((n) => ({ season_number: n })), last_episode_to_air: { season_number: 7 } }, [1])).toEqual([2, 3, 4, 7]);
    expect(announcedSeasons({ seasons: [1, 2].map((n) => ({ season_number: n })) }, [1, 2])).toEqual([]);
  });

  it('lists every season of an ended show that is not here, in order, not only the last one', async () => {
    await start();
    tmdb.show = { status: 'Ended', nextAirDate: null, lastSeason: 7, seasonList: [0, 1, 2, 3, 4, 5, 6, 7] };
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', 'Breaking.Bad.S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const s = await show();
    expect(s.seasons.map((x: { seasonNumber: number }) => x.seasonNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.seasons.slice(1).every((x: { announced: boolean; id: number | null }) => x.announced && x.id === null)).toBe(true);
    expect(s.nextEpisode).toBeNull();
  });

  it('takes the next episode that has not aired yet', () => {
    const ep = (s: number, e: number, airDate: string | null) => ({ seasonNumber: s, episodeNumber: e, title: null, overview: null, airDate, runtime: null, stillPath: null });
    expect(nextToAir([ep(1, 5, '2026-12-10'), ep(1, 6, '2026-12-17'), ep(2, 1, null)], '2026-12-13')).toMatchObject({ episodeNumber: 6 });
    expect(nextToAir([ep(1, 6, '2026-12-13')], '2026-12-13')).toMatchObject({ episodeNumber: 6 });
    expect(nextToAir([ep(1, 5, '2026-12-10')], '2026-12-13')).toBeNull();
  });
});
