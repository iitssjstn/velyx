import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectionItems, collections, genres, movieGenres, movies } from '../src/db/schema.js';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';

let env: TestEnv;
let admin: string;
const ids: Record<string, number> = {};

beforeEach(async () => {
  env = await createTestEnv();
  admin = await setupAdmin(env.app);
  for (const f of ['Matrix (1999).mkv', 'Matrix Reloaded (2003).mkv', 'Matrix Origins (1990).mkv', 'Heat (1995).mkv', 'Frozen (2013).mkv']) touch(path.join(env.mediaDir, 'movies', f));
  await addLibrary(env, admin, 'movies', 'movies');
  for (const m of env.ctx.db.select().from(movies).all()) ids[m.title] = m.id;
  const db = env.ctx.db;
  // A TMDB collection: an earlier and a later part.
  const c = db.insert(collections).values({ kind: 'auto', tmdbId: 2344, name: 'The Matrix Collection', sortTitle: 'matrix collection' }).returning().get();
  for (const t of ['Matrix', 'Matrix Reloaded', 'Matrix Origins']) db.insert(collectionItems).values({ collectionId: c.id, movieId: ids[t] }).run();
  // Heat shares two genres with The Matrix; Frozen none.
  const action = db.insert(genres).values({ name: 'Action' }).returning().get();
  const crime = db.insert(genres).values({ name: 'Crime' }).returning().get();
  const family = db.insert(genres).values({ name: 'Family' }).returning().get();
  for (const t of ['Matrix', 'Heat']) for (const g of [action, crime]) db.insert(movieGenres).values({ movieId: ids[t], genreId: g.id }).run();
  db.insert(movieGenres).values({ movieId: ids.Frozen, genreId: family.id }).run();
  db.update(movies).set({ minAge: 16 }).where(eq(movies.id, ids.Heat)).run();
});
afterEach(async () => {
  await env.cleanup();
});

const suggestion = async (cookie: string, title: string) => {
  const res = await env.app.inject({ url: `/api/movies/${ids[title]}/suggestion`, headers: { cookie } });
  return { status: res.statusCode, body: res.json() };
};

describe('watch this too (the card at the end of a movie)', () => {
  it('suggests the next part of the collection, not an earlier one', async () => {
    const { status, body } = await suggestion(admin, 'Matrix');
    expect(status).toBe(200);
    expect(body.suggestion).toMatchObject({ id: ids['Matrix Reloaded'], title: 'Matrix Reloaded', year: 2003, reason: 'collection' });
  });

  it('then a similar movie that was not watched yet, and nothing when there is none', async () => {
    await env.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { movieId: ids['Matrix Reloaded'], positionSec: 5900, durationSec: 6000 } });
    // The earlier part ranks highest among the similar movies (same collection), then the same genre.
    expect((await suggestion(admin, 'Matrix')).body.suggestion).toMatchObject({ id: ids['Matrix Origins'], reason: 'similar' });
    await env.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { movieId: ids['Matrix Origins'], positionSec: 5900, durationSec: 6000 } });
    expect((await suggestion(admin, 'Matrix')).body.suggestion).toMatchObject({ id: ids.Heat, reason: 'similar' });
    expect((await suggestion(admin, 'Frozen')).body.suggestion).toBeNull();
  });

  it('only suggests what the viewer may see', async () => {
    const other = await createUser(env.app, admin, 'viewer');
    await env.app.inject({ method: 'PUT', url: `/api/users/${other.id}`, headers: { cookie: admin }, payload: { libraryIds: [] } });
    await env.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { movieId: ids['Matrix Reloaded'], positionSec: 5900, durationSec: 6000 } });
    await env.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { movieId: ids['Matrix Origins'], positionSec: 5900, durationSec: 6000 } });
    const kid = (await env.app.inject({ method: 'POST', url: '/api/profiles', headers: { cookie: admin }, payload: { name: 'Kid', maxAge: 9 } })).json();
    env.ctx.db.update(movies).set({ minAge: 6 }).where(eq(movies.id, ids.Matrix)).run();
    await env.app.inject({ method: 'POST', url: '/api/profiles/select', headers: { cookie: admin }, payload: { id: kid.id } });
    // Heat is rated 16 and the other parts have no rating: nothing for a kids profile of 9.
    expect((await suggestion(admin, 'Matrix')).body.suggestion).toBeNull();
    // Without access to the movie itself: not found.
    expect((await suggestion(other.cookie, 'Matrix')).status).toBe(404);
  });
});
