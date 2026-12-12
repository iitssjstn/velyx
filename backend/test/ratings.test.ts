import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { movies, shows } from '../src/db/schema.js';
import { ageOf, fromContentRatings, fromReleaseDates, pickRating } from '../src/services/ratings.js';
import { addLibrary, createTestEnv, setupAdmin, touch, type TestEnv } from './helpers.js';
import { createMockTmdb, type MockTmdb } from './tmdb-mock.js';

describe('age ratings', () => {
  it('reads the ages of the common rating systems', () => {
    expect(ageOf('NL', 'AL')).toBe(0);
    expect(ageOf('NL', '12')).toBe(12);
    expect(ageOf('US', 'PG-13')).toBe(13);
    expect(ageOf('US', 'TV-MA')).toBe(17);
    expect(ageOf('GB', '12A')).toBe(12);
    expect(ageOf('DE', 'FSK 16')).toBe(16);
    expect(ageOf('FR', '-12')).toBe(12);
    expect(ageOf('US', 'NR')).toBeNull();
    expect(ageOf('US', '')).toBeNull();
  });

  it('takes the Dutch rating first, then the US one, then others', () => {
    expect(pickRating([{ country: 'US', certification: 'R' }, { country: 'NL', certification: '16' }])).toEqual({ certification: 'NL 16', minAge: 16 });
    expect(pickRating([{ country: 'JP', certification: 'G' }, { country: 'US', certification: 'PG' }])).toEqual({ certification: 'US PG', minAge: 8 });
    expect(pickRating([{ country: 'US', certification: 'NR' }, { country: 'DE', certification: '6' }])).toEqual({ certification: 'DE 6', minAge: 6 });
    expect(pickRating([])).toEqual({ certification: null, minAge: null });
  });

  it('reads TMDB answers, theatrical releases first', () => {
    expect(fromReleaseDates({ results: [{ iso_3166_1: 'NL', release_dates: [{ certification: '16', type: 5 }, { certification: '12', type: 3 }, { certification: '', type: 4 }] }] })).toEqual([
      { country: 'NL', certification: '12' },
      { country: 'NL', certification: '16' },
    ]);
    expect(fromContentRatings({ results: [{ iso_3166_1: 'US', rating: 'TV-14' }, { iso_3166_1: 'NL', rating: '' }] })).toEqual([{ country: 'US', certification: 'TV-14' }]);
  });
});

describe('age ratings from the metadata', () => {
  let env: TestEnv;
  let tmdb: MockTmdb;
  let admin: string;
  afterEach(async () => {
    await env.cleanup();
  });

  it('stores the rating when a title is matched, and looks up the ones without later', async () => {
    tmdb = createMockTmdb();
    env = await createTestEnv({ fetchImpl: tmdb.fetch, tmdbKey: 'test-key' });
    admin = await setupAdmin(env.app);
    touch(path.join(env.mediaDir, 'movies', 'Interstellar (2014).mkv'));
    touch(path.join(env.mediaDir, 'movies', 'The Matrix (1999).mkv'));
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 1', 'Breaking Bad S01E01.mkv'));
    await addLibrary(env, admin, 'movies', 'movies');
    await addLibrary(env, admin, 'shows', 'tv');
    const db = env.ctx.db;
    const byTitle = (t: string) => db.select().from(movies).all().find((m) => m.title === t)!;
    expect(byTitle('Interstellar')).toMatchObject({ certification: 'NL 12', minAge: 12 });
    expect(byTitle('The Matrix')).toMatchObject({ certification: 'US R', minAge: 17 });
    expect(db.select().from(shows).get()).toMatchObject({ certification: 'US TV-MA', minAge: 17 });
    // The detail pages give the rating to website and app.
    const movie = await env.app.inject({ url: `/api/movies/${byTitle('Interstellar').id}`, headers: { cookie: admin } });
    expect(movie.json()).toMatchObject({ minAge: 12, certification: 'NL 12' });
    const show = await env.app.inject({ url: `/api/shows/${db.select().from(shows).get()!.id}`, headers: { cookie: admin } });
    expect(show.json()).toMatchObject({ minAge: 17, certification: 'US TV-MA' });

    // Titles matched before ratings existed get theirs from the background job.
    db.update(movies).set({ certification: null, minAge: null, ratingCheckedAt: null }).run();
    tmdb.offline = true;
    expect(await env.ctx.metadata.backfillRatings()).toBe(0);
    expect(byTitle('Interstellar').ratingCheckedAt).toBeNull();
    tmdb.offline = false;
    expect(await env.ctx.metadata.backfillRatings()).toBe(2);
    expect(byTitle('Interstellar').minAge).toBe(12);
    // Done: nothing left to look up, until a title without a rating is a week old.
    expect(await env.ctx.metadata.backfillRatings()).toBe(0);
    db.update(movies).set({ minAge: null, ratingCheckedAt: 1 }).where(eq(movies.id, byTitle('The Matrix').id)).run();
    expect(await env.ctx.metadata.backfillRatings()).toBe(1);
  });
});
