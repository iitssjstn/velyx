import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, fakeProbe, setupAdmin, touch, type TestEnv } from './helpers.js';
import { FRAME_H, FRAME_W, frameStats, type FrameStats } from '../src/services/segments/visual.js';
import { movieCredits, movieTailWindow } from '../src/services/segments/movie-credits.js';
import type { FrameReader } from '../src/services/segments/readers.js';
import type { ChapterReader } from '../src/services/segments/readers.js';
import { episodes, episodeSegments, movies, movieSegments } from '../src/db/schema.js';

const DURATION = 6000;
const CREDITS_AT = 5400;

/** A busy picture (a scene) or white lines of text on black (a credits card). */
function picture(kind: 'scene' | 'credits', seed: number): Uint8Array {
  const f = new Uint8Array(FRAME_W * FRAME_H);
  if (kind === 'scene') {
    let s = seed;
    for (let i = 0; i < f.length; i++) f[i] = 60 + Math.floor(((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32) * 150);
    return f;
  }
  f.fill(4);
  for (let line = 0; line < 6; line++) {
    const y0 = 20 + line * 25 + (seed % 10);
    for (let y = y0; y < y0 + 4; y++) for (let x = 90; x < 230; x++) if (x % 7 < 3 && (x >> 4) % 3 !== 2) f[y * FRAME_W + x] = 220;
  }
  return f;
}

/** The movie's picture: scenes, then credits cards from `creditsAt` to the end (none when null). */
function movieReader(creditsAt: (file: string) => number | null, reads: string[] = []): FrameReader {
  return async (file, start, duration, mode) => {
    reads.push(`${path.basename(file)}:${mode}`);
    const at = creditsAt(file);
    const step = mode === 'keyframes' ? 2 : 0.5;
    const out: FrameStats[] = [];
    for (let t = start; t < Math.min(start + duration, DURATION); t += step) {
      out.push(frameStats(picture(at !== null && t >= at ? 'credits' : 'scene', Math.round(t * 2) + 1), t));
    }
    return out;
  };
}

/**
 * A movie whose credits open with names over the picture (a smooth shot with lines of text, 8 s of
 * artwork between them) from `styledAt`, then plain cards from `cardsAt`.
 */
function styledReader(styledAt: number, cardsAt: number): FrameReader {
  const shot = (seed: number) => {
    const f = new Uint8Array(FRAME_W * FRAME_H);
    for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) f[y * FRAME_W + x] = Math.round(40 + ((x + seed) % FRAME_W) / 2.5 + y / 3);
    return f;
  };
  const names = (seed: number) => {
    const f = shot(seed);
    for (let line = 0; line < 4; line++) {
      const y0 = 20 + line * 25 + (seed % 10);
      for (let y = y0; y < y0 + 4; y++) for (let x = 90; x < 230; x++) if (x % 7 < 3 && (x >> 4) % 3 !== 2) f[y * FRAME_W + x] = 250;
    }
    return f;
  };
  return async (_file, start, duration, mode) => {
    const step = mode === 'keyframes' ? 2 : 0.5;
    const out: FrameStats[] = [];
    for (let t = start; t < Math.min(start + duration, DURATION); t += step) {
      const seed = Math.round(t * 2) + 1;
      const kind = t >= cardsAt ? picture('credits', seed) : t >= styledAt ? (Math.floor((t - styledAt) / 8) % 2 === 0 ? names(seed) : shot(seed)) : picture('scene', seed);
      out.push(frameStats(kind, t));
    }
    return out;
  };
}

let env: TestEnv | null = null;
afterEach(async () => {
  await env?.cleanup();
  env = null;
});

async function setup(files: string[], readers: { frameReader?: FrameReader; chapterReader?: ChapterReader }) {
  env = await createTestEnv({
    // Detection is on in tests when an audio reader is given; movies never read audio.
    audioReader: async () => new Int16Array(0),
    segmentRetryMs: 20,
    prober: async () => fakeProbe({ durationSec: DURATION }),
    ...readers,
  });
  const admin = await setupAdmin(env.app);
  for (const f of files) touch(path.join(env.mediaDir, 'movies', f));
  await addLibrary(env, admin, 'movies', 'movies');
  await env.ctx.segments.whenIdle();
  const id = (title: string) => env!.ctx.db.select().from(movies).all().find((m) => m.title === title)!.id;
  const post = (payload: object) => env!.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload });
  const get = async (url: string) => (await env!.app.inject({ url, headers: { cookie: admin } })).json();
  return { env, admin, id, post, get };
}

describe('movie credits (pure)', () => {
  it('reads the last 20 minutes, or a quarter of a short movie', () => {
    expect(movieTailWindow(6000)).toEqual({ start: 4800, end: 6000 });
    expect(movieTailWindow(2400)).toEqual({ start: 1800, end: 2400 });
  });

  it('prefers chapters, falls back to the picture, and ignores credits too early in the movie', () => {
    const visual = { start: 5400.04, end: 6000, postCredits: null, confidence: 'high' as const, kind: 'card' as const };
    const chapters = { recap: null, intro: null, credits: { start: 5380, end: 5900 }, postCredits: { start: 5900, end: 6000 } };
    expect(movieCredits(chapters, visual, 6000)).toMatchObject({ start: 5380, source: 'chapters', confidence: 'high', postCredits: { start: 5900 } });
    expect(movieCredits(null, visual, 6000)).toMatchObject({ start: 5400, source: 'video', confidence: 'high' });
    // Text on black at 60 %: a title card or letter in the story, not the credits.
    expect(movieCredits(null, { ...visual, start: 3600 }, 6000)).toBeNull();
    expect(movieCredits(null, { ...visual, start: 5990 }, 6000)).toBeNull();
    expect(movieCredits(null, null, 6000)).toBeNull();
  });
});

describe('movie credits detection', () => {
  it('finds the credits of a movie in the picture of its closing part', async () => {
    const reads: string[] = [];
    const h = await setup(['Interstellar (2014).mkv', 'Arrival (2016).mkv'], {
      frameReader: movieReader((f) => (f.includes('Interstellar') ? CREDITS_AT : null), reads),
    });
    const row = h.env.ctx.db.select().from(movieSegments).where(eq(movieSegments.movieId, h.id('Interstellar'))).get()!;
    expect(row).toMatchObject({ status: 'analyzed', creditsSource: 'video', creditsConfidence: 'high' });
    expect(Math.abs(row.creditsStart! - CREDITS_AT)).toBeLessThanOrEqual(1);
    const none = h.env.ctx.db.select().from(movieSegments).where(eq(movieSegments.movieId, h.id('Arrival'))).get()!;
    expect(none).toMatchObject({ status: 'analyzed', creditsStart: null });
    // Only keyframes of the closing part, then a closer look where the credits start.
    expect(reads.filter((r) => r.startsWith('Interstellar'))).toEqual(['Interstellar (2014).mkv:keyframes', 'Interstellar (2014).mkv:dense']);
    expect(h.env.ctx.segments.status().movies).toMatchObject({ total: 2, analyzed: 2, credits: 1, pending: 0, errors: 0 });
    // Analysed once: a new scan does not read the movie again.
    reads.length = 0;
    h.env.ctx.segments.enqueuePending();
    await h.env.ctx.segments.whenIdle();
    expect(reads).toEqual([]);
  });

  it('starts the credits at their styled opening, not at the plain cards after it', async () => {
    const h = await setup(['Dune (2021).mkv'], { frameReader: styledReader(5200, 5400) });
    const row = h.env.ctx.db.select().from(movieSegments).get()!;
    expect(row.creditsStart).not.toBeNull();
    expect(Math.abs(row.creditsStart! - 5200)).toBeLessThanOrEqual(1);
  });

  it('takes the credits from chapter markers without reading the picture', async () => {
    const reads: string[] = [];
    const h = await setup(['Interstellar (2014).mkv'], {
      frameReader: movieReader(() => CREDITS_AT, reads),
      chapterReader: async () => [
        { start: 0, end: 5350, title: 'Chapter 1' },
        { start: 5350, end: DURATION, title: 'End Credits' },
      ],
    });
    expect(h.env.ctx.db.select().from(movieSegments).get()).toMatchObject({ creditsStart: 5350, creditsSource: 'chapters' });
    expect(reads).toEqual([]);
  });

  it('gives the player the credits of a movie to skip, and nothing for a weak guess or none', async () => {
    const h = await setup(['Interstellar (2014).mkv', 'Arrival (2016).mkv'], {
      frameReader: movieReader((f) => (f.includes('Interstellar') ? CREDITS_AT : null)),
    });
    const movie = await h.get(`/api/movies/${h.id('Interstellar')}`);
    expect(movie.segments).toMatchObject({ fileId: movie.files[0].id, recap: null, intro: null, credits: { start: expect.any(Number), end: expect.any(Number) } });
    expect(Math.abs(movie.segments.credits.start - CREDITS_AT)).toBeLessThanOrEqual(5);
    expect((await h.get(`/api/movies/${h.id('Arrival')}`)).segments).toBeNull();
    // A weak guess is not offered.
    h.env.ctx.db.update(movieSegments).set({ creditsConfidence: 'low' }).where(eq(movieSegments.movieId, h.id('Interstellar'))).run();
    expect((await h.get(`/api/movies/${h.id('Interstellar')}`)).segments).toBeNull();
  });

  it('counts a movie as watched at 90 %, not where its credits start', async () => {
    const h = await setup(['Interstellar (2014).mkv'], {
      frameReader: movieReader(() => CREDITS_AT),
    });
    const interstellar = h.id('Interstellar');
    h.env.ctx.db.insert(movieSegments).values({ movieId: interstellar, status: 'analyzed', version: 1, creditsStart: 4800, creditsEnd: DURATION, creditsConfidence: 'high', creditsSource: 'chapters' }).onConflictDoUpdate({ target: movieSegments.movieId, set: { creditsStart: 4800, creditsConfidence: 'high' } }).run();
    // Past the start of the credits but under 90 %: not yet watched.
    expect((await h.post({ movieId: interstellar, positionSec: 5000, durationSec: DURATION })).json()).toMatchObject({ completed: false });
    expect((await h.post({ movieId: interstellar, positionSec: DURATION * 0.9 + 1, durationSec: DURATION })).json()).toMatchObject({ completed: true, positionSec: 0 });
  });
});

describe('movie credits set by hand', () => {
  it('lists the movies with their credits and lets an administrator set them; detection leaves them alone', async () => {
    const reads: string[] = [];
    const h = await setup(['Interstellar (2014).mkv', 'Arrival (2016).mkv'], {
      frameReader: movieReader((f) => (f.includes('Interstellar') ? CREDITS_AT : null), reads),
    });
    const put = (id: number, payload: object, cookie = h.admin) => h.env.app.inject({ method: 'PUT', url: `/api/admin/segments/movies/${id}`, headers: { cookie }, payload });
    const list = (await h.get('/api/admin/segments/movies')).movies;
    expect(list.map((m: { title: string }) => m.title)).toEqual(['Arrival', 'Interstellar']);
    expect(list[0]).toMatchObject({ duration: DURATION, segments: { status: 'analyzed', credits: null, manual: false } });
    expect(list[1].segments).toMatchObject({ credits: { source: 'video' }, manual: false });

    // Arrival had none found: set by hand, the player offers them.
    const res = await put(h.id('Arrival'), { credits: { start: 5500, end: 5950 }, postCredits: { start: 5950, end: 6000 } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ credits: { start: 5500, end: 5950, source: 'manual' }, postCredits: { start: 5950, end: 6000 }, manual: true });
    expect((await h.get(`/api/movies/${h.id('Arrival')}`)).segments).toMatchObject({ credits: { start: 5500, end: 5950 }, postCredits: { start: 5950, end: 6000 }, manual: true });
    expect(h.env.ctx.segments.status().movies).toMatchObject({ manual: 1 });

    // Analysing everything again keeps it, and does not even read the movie.
    reads.length = 0;
    h.env.ctx.segments.reanalyze('all');
    await h.env.ctx.segments.whenIdle();
    expect(reads.some((r) => r.startsWith('Arrival'))).toBe(false);
    expect((await h.get(`/api/movies/${h.id('Arrival')}`)).segments).toMatchObject({ credits: { start: 5500 }, manual: true });

    // "No credits" by hand: the player offers nothing.
    expect((await put(h.id('Interstellar'), { credits: null })).statusCode).toBe(200);
    expect((await h.get(`/api/movies/${h.id('Interstellar')}`)).segments).toBeNull();

    const audit = JSON.stringify(await h.get('/api/admin/audit'));
    expect(audit).toContain('movie ');
    expect(audit).toContain('Arrival');
  });

  it('checks the times, and is for administrators only', async () => {
    const h = await setup(['Arrival (2016).mkv'], { frameReader: movieReader(() => null) });
    const arrival = h.id('Arrival');
    const put = (payload: object, cookie = h.admin, id = arrival) => h.env.app.inject({ method: 'PUT', url: `/api/admin/segments/movies/${id}`, headers: { cookie }, payload });
    expect((await put({ credits: { start: 5500, end: DURATION + 60 } })).statusCode).toBe(400);
    expect((await put({ credits: { start: 5500, end: 5400 } })).statusCode).toBe(400);
    expect((await put({ credits: { start: 5500, end: 5900 }, postCredits: { start: 5800, end: 5990 } })).statusCode).toBe(400);
    expect((await put({ credits: null, postCredits: { start: 5800, end: 5990 } })).statusCode).toBe(400);
    expect((await put({ credits: { start: 5500, end: 5900 }, intro: null })).statusCode).toBe(400);
    expect((await put({ credits: { start: 5500, end: 5900 } }, h.admin, 9999)).statusCode).toBe(404);
    const viewer = await createUser(h.env.app, h.admin, 'viewer');
    expect((await put({ credits: { start: 5500, end: 5900 } }, viewer.cookie)).statusCode).toBe(403);
    expect((await h.env.app.inject({ url: '/api/admin/segments/movies', headers: { cookie: viewer.cookie } })).statusCode).toBe(403);
    expect((await h.env.app.inject({ method: 'DELETE', url: `/api/admin/segments/movies/${arrival}`, headers: { cookie: viewer.cookie } })).statusCode).toBe(403);
    expect(h.env.ctx.db.select().from(movieSegments).get()).toMatchObject({ manual: false });
  });

  it('removing the correction analyses the movie again', async () => {
    const reads: string[] = [];
    const h = await setup(['Interstellar (2014).mkv'], { frameReader: movieReader(() => CREDITS_AT, reads) });
    const interstellar = h.id('Interstellar');
    await h.env.app.inject({ method: 'PUT', url: `/api/admin/segments/movies/${interstellar}`, headers: { cookie: h.admin }, payload: { credits: { start: 100, end: 200 } } });
    reads.length = 0;
    const res = await h.env.app.inject({ method: 'DELETE', url: `/api/admin/segments/movies/${interstellar}`, headers: { cookie: h.admin } });
    expect(res.json()).toEqual({ ok: true, removed: true });
    await h.env.ctx.segments.whenIdle();
    expect(reads.length).toBeGreaterThan(0);
    const row = h.env.ctx.db.select().from(movieSegments).get()!;
    expect(row).toMatchObject({ manual: false, creditsSource: 'video' });
    expect(Math.abs(row.creditsStart! - CREDITS_AT)).toBeLessThanOrEqual(1);
  });
});

describe('episodes count as watched at 90 %', () => {
  it('also when sure credits start earlier', async () => {
    env = await createTestEnv();
    const admin = await setupAdmin(env.app);
    touch(path.join(env.mediaDir, 'tv', 'Breaking Bad', 'S01E01.mkv'));
    await addLibrary(env, admin, 'shows', 'tv');
    const [a] = env.ctx.db.select().from(episodes).all();
    env.ctx.db.insert(episodeSegments).values({ episodeId: a.id, status: 'analyzed', method: 'automatic', version: 1, creditsStart: 2400, creditsEnd: 3000, creditsConfidence: 'high' }).run();
    const post = (positionSec: number) => env!.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { episodeId: a.id, positionSec, durationSec: 3000 } });
    expect((await post(2500)).json()).toMatchObject({ completed: false });
    expect((await post(2710)).json()).toMatchObject({ completed: true });
  });
});
