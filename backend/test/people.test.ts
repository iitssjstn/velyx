import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { movies, shows } from '../src/db/schema.js';
import { ageOf, socialsOf, titlesOf } from '../src/services/people.js';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';
import { createMockTmdb, type MockTmdb } from './tmdb-mock.js';

let env: TestEnv | null = null;
let tmdb: MockTmdb;
afterEach(async () => {
  await env?.cleanup();
  env = null;
});

async function start() {
  tmdb = createMockTmdb();
  env = await createTestEnv({ fetchImpl: tmdb.fetch, tmdbKey: 'test-key' });
  const admin = await setupAdmin(env.app);
  touch(path.join(env.mediaDir, 'films', 'Interstellar (2014).mkv'));
  touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'S01E01.mkv'));
  const films = await addLibrary(env, admin, 'movies', 'films');
  const tv = await addLibrary(env, admin, 'shows', 'tv');
  const get = (url: string, cookie = admin) => env!.app.inject({ url, headers: { cookie } });
  return { env, admin, films, tv, get };
}

describe('person (pure)', () => {
  it('works out the age, also at death', () => {
    const today = new Date('2026-12-02T12:00:00Z');
    expect(ageOf('1969-11-04', null, today)).toBe(57);
    expect(ageOf('1969-12-04', null, today)).toBe(56);
    expect(ageOf('1946-03-14', '2008-01-22', today)).toBe(61);
    expect(ageOf(null, null, today)).toBeNull();
    expect(ageOf('rubbish', null, today)).toBeNull();
  });

  it('links only to well-formed accounts', () => {
    expect(socialsOf({ instagram_id: 'someone', twitter_id: '@some_one', imdb_id: 'nm0000190', facebook_id: 'javascript:alert(1)', youtube_id: 'UCabc', tiktok_id: null })).toEqual({
      instagram: 'https://www.instagram.com/someone',
      x: 'https://x.com/some_one',
      tiktok: null,
      facebook: null,
      youtube: 'https://www.youtube.com/channel/UCabc',
      imdb: 'https://www.imdb.com/name/nm0000190',
    });
    expect(socialsOf(undefined).imdb).toBeNull();
  });

  it('lists every title once with its roles, newest first, without talk shows', () => {
    const titles = titlesOf({
      id: 1,
      name: 'A',
      combined_credits: {
        cast: [
          { id: 1, media_type: 'movie', title: 'Old', release_date: '2001-01-01', character: 'Hero' },
          { id: 2, media_type: 'tv', name: 'Chat', first_air_date: '2020-01-01', genre_ids: [10767] },
          { id: 3, media_type: 'tv', name: 'New', first_air_date: '2019-01-01', character: 'Cop' },
        ],
        crew: [{ id: 1, media_type: 'movie', title: 'Old', release_date: '2001-01-01', job: 'Producer' }],
      },
    });
    expect(titles.map((t) => [t.title, t.role])).toEqual([
      ['New', 'Cop'],
      ['Old', 'Hero, Producer'],
    ]);
  });
});

describe('GET /api/people/:tmdbId', () => {
  it('gives the person with what is on the server first, then the rest', async () => {
    const h = await start();
    const res = await h.get('/api/people/10297');
    expect(res.statusCode).toBe(200);
    const p = res.json();
    expect(p).toMatchObject({ tmdbId: 10297, name: 'Matthew McConaughey', placeOfBirth: 'Uvalde, Texas, USA', birthday: '1969-11-04', deathday: null, complete: true, biography: 'American actor.' });
    expect(typeof p.age).toBe('number');
    expect(p.socials).toMatchObject({ instagram: 'https://www.instagram.com/officiallymcconaughey', x: 'https://x.com/McConaughey', imdb: 'https://www.imdb.com/name/nm0000190', facebook: null });
    const movie = h.env.ctx.db.select().from(movies).get()!;
    const show = h.env.ctx.db.select().from(shows).get()!;
    expect(p.library).toEqual([
      expect.objectContaining({ type: 'movie', id: movie.id, title: 'Interstellar', role: 'Cooper' }),
      expect.objectContaining({ type: 'show', id: show.id, title: 'Breaking Bad', role: 'Himself' }),
    ]);
    // The rest: not on the server, no talk shows, each title once.
    expect(p.other.map((t: { title: string; id: number | null }) => [t.title, t.id])).toEqual([
      ['True Detective', null],
      ['Dallas Buyers Club', null],
    ]);
    expect(p.other[1].role).toBe('Ron, Producer');
  });

  it('only shows titles from libraries the viewer can see', async () => {
    const h = await start();
    const anna = await createUser(h.env.app, h.admin, 'anna');
    await h.env.app.inject({ method: 'PUT', url: `/api/users/${anna.id}`, headers: { cookie: h.admin }, payload: { libraryIds: [h.tv.id] } });
    const p = (await h.get('/api/people/10297', anna.cookie)).json();
    expect(p.library.map((t: { title: string }) => t.title)).toEqual(['Breaking Bad']);
    // Interstellar is still in the list, but as a title that is not here (no id, nothing to open).
    expect(p.other).toContainEqual(expect.objectContaining({ title: 'Interstellar', id: null }));
  });

  it('asks TMDB once a day per person', async () => {
    const h = await start();
    await h.get('/api/people/10297');
    await h.get('/api/people/10297');
    expect(tmdb.calls.filter((c) => c.startsWith('/3/person/10297')).length).toBe(1);
  });

  it('shows what the server knows when TMDB is away, and 404 for an unknown person', async () => {
    const h = await start();
    tmdb.offline = true;
    const p = (await h.get('/api/people/10297')).json();
    expect(p).toMatchObject({ name: 'Matthew McConaughey', complete: false, biography: null, other: [] });
    expect(p.library.map((t: { title: string }) => t.title)).toEqual(['Interstellar']);
    tmdb.offline = false;
    expect((await h.get('/api/people/999999')).statusCode).toBe(404);
    expect((await h.get('/api/people/abc')).statusCode).toBe(404);
  });

  it('needs a signed-in user, and the cast of a title carries the TMDB id', async () => {
    const h = await start();
    expect((await h.env.app.inject({ url: '/api/people/10297' })).statusCode).toBe(401);
    const movie = h.env.ctx.db.select().from(movies).get()!;
    const detail = (await h.get(`/api/movies/${movie.id}`)).json();
    expect(detail.cast ?? detail.people ?? detail).toBeTruthy();
    expect(JSON.stringify(detail)).toContain('"tmdbId":10297');
  });
});
