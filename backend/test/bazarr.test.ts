import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, setupAdmin, touch, type TestEnv } from './helpers.js';
import { mediaFiles, movies, shows, subtitleDelays, subtitles } from '../src/db/schema.js';

const KEY = 'bazarr-api-key-1234567890';
let env: TestEnv;
let admin: string;
let bazarrCalls: Array<{ method: string; path: string; query: URLSearchParams }>;
/** What the fake Bazarr does when asked to act (search, sync, translate); resolves when "done". */
let onPatch: (url: URL) => Promise<Response>;
/** The job queue of a fake Bazarr 1.5 or later (null: an older Bazarr without one). */
let queue: Array<{ job_id: number; job_name: string; status: string }> | null;

const films = () => path.join(env.mediaDir, 'films');
const tv = () => path.join(env.mediaDir, 'tv');

const fakeFetch = async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const method = init?.method ?? 'GET';
  if (url.host === 'arr.local:8989') {
    if (url.pathname.endsWith('/system/status')) return Response.json({ version: '4.0.0' });
    if (url.pathname.endsWith('/movie')) return Response.json([{ id: 8, title: 'Heat', tmdbId: 949 }]);
    if (url.pathname.endsWith('/series')) return Response.json([{ id: 4, title: 'Reacher', tmdbId: 108978, tvdbId: 366924 }]);
    return new Response(null, { status: 404 });
  }
  if (url.host !== 'bazarr.local:6767') throw new Error('network disabled in tests');
  bazarrCalls.push({ method, path: url.pathname, query: url.searchParams });
  if ((init?.headers as Record<string, string>)['X-API-KEY'] !== KEY) return new Response('Unauthorized', { status: 401 });
  if (url.pathname === '/api/system/status') return Response.json({ data: { bazarr_version: '1.4.3' } });
  if (url.pathname === '/api/system/jobs' && queue) return Response.json({ data: queue });
  if (url.pathname === '/api/system/languages')
    return Response.json([
      { name: 'Dutch', code2: 'nl', code3: 'dut', enabled: true },
      { name: 'English', code2: 'en', code3: 'eng', enabled: true },
      { name: 'German', code2: 'de', code3: 'ger', enabled: false },
    ]);
  if (url.pathname === '/api/movies' && method === 'GET')
    return Response.json({
      data: [
        {
          radarrId: 8,
          title: 'Heat',
          subtitles: [
            { name: 'English', code2: 'en', path: '/movies/Heat (1995)/Heat.1995.en.srt', forced: false, hi: false },
            { name: 'English', code2: 'en', path: null, forced: false, hi: false },
          ],
        },
      ],
    });
  if (url.pathname === '/api/episodes' && method === 'GET')
    return Response.json({
      data: [
        { sonarrSeriesId: 4, sonarrEpisodeId: 101, season: 1, episode: 1, subtitles: [] },
        { sonarrSeriesId: 4, sonarrEpisodeId: 102, season: 1, episode: 2, subtitles: [] },
      ],
    });
  if (method === 'PATCH') return onPatch(url);
  return new Response(null, { status: 404 });
};

const connectArr = (service: 'sonarr' | 'radarr') =>
  env.app.inject({ method: 'PUT', url: `/api/admin/arr/${service}`, headers: { cookie: admin }, payload: { url: `http://arr.local:8989/${service}`, apiKey: 'arr-api-key-1234567890' } });
const connectBazarr = (apiKey = KEY) => env.app.inject({ method: 'PUT', url: '/api/admin/bazarr', headers: { cookie: admin }, payload: { url: 'http://bazarr.local:6767/', apiKey } });
const heatFile = () => env.ctx.db.select().from(mediaFiles).where(eq(mediaFiles.movieId, env.ctx.db.select().from(movies).where(eq(movies.title, 'Heat')).get()!.id)).get()!;
const improve = (fileId: number, cookie = admin) => env.app.inject({ url: `/api/media/${fileId}/subtitles/improve`, headers: { cookie } });
const ask = (fileId: number, payload: object, cookie = admin) => env.app.inject({ method: 'POST', url: `/api/media/${fileId}/subtitles/improve`, headers: { cookie }, payload });

async function finished(fileId: number) {
  for (let i = 0; i < 100; i++) {
    const job = (await improve(fileId)).json().job;
    if (job && job.state !== 'running') return job;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('Bazarr job did not finish');
}

beforeEach(async () => {
  bazarrCalls = [];
  queue = null;
  onPatch = async () => new Response(null, { status: 204 });
  env = await createTestEnv({ fetchImpl: fakeFetch });
  admin = await setupAdmin(env.app, 'justin');
  touch(path.join(films(), 'Heat (1995)/Heat.1995.mkv'), 'x'.repeat(100));
  touch(path.join(films(), 'Heat (1995)/Heat.1995.en.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  for (const f of ['S01E01.mkv', 'S01E02.mkv']) touch(path.join(tv(), 'Reacher', f), 'x'.repeat(100));
  await addLibrary(env, admin, 'movies', 'films');
  await addLibrary(env, admin, 'shows', 'tv');
  env.ctx.db.update(movies).set({ tmdbId: 949 }).where(eq(movies.title, 'Heat')).run();
  env.ctx.db.update(shows).set({ tmdbId: 108978, tvdbId: 366924 }).run();
  await connectArr('radarr');
  await connectArr('sonarr');
});
afterEach(async () => {
  await env.ctx.scans.whenIdle();
  await env.cleanup();
});

describe('Bazarr settings', () => {
  it('connects only for an administrator, checks the key, and never shows it', async () => {
    const viewer = await createUser(env.app, admin, 'anna');
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/bazarr', headers: { cookie: viewer.cookie }, payload: { url: 'http://bazarr.local:6767', apiKey: KEY } })).statusCode).toBe(403);
    expect((await connectBazarr('wrong-key-1234567890')).statusCode).toBe(502);
    const res = await connectBazarr();
    expect(res.json()).toEqual({ url: 'http://bazarr.local:6767', hasKey: true, version: '1.4.3' });
    const shown = (await env.app.inject({ url: '/api/admin/bazarr', headers: { cookie: admin } })).json();
    expect(shown).toEqual({ url: 'http://bazarr.local:6767', hasKey: true });
    expect(JSON.stringify(shown)).not.toContain(KEY);
    // The saved key stays for the same address, and never goes to another one.
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/bazarr', headers: { cookie: admin }, payload: { url: 'http://bazarr.local:6767' } })).statusCode).toBe(200);
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/bazarr', headers: { cookie: admin }, payload: { url: 'http://elsewhere.local:6767' } })).statusCode).toBe(400);
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/bazarr', headers: { cookie: admin }, payload: { url: 'http://bazarr.local:6767', apiKey: KEY, extra: 1 } })).statusCode).toBe(400);
    const audit = JSON.stringify((await env.app.inject({ url: '/api/admin/audit', headers: { cookie: admin } })).json());
    expect(audit).toContain('bazarr connected');
  });

  it('hides "Improve subtitle" until Bazarr is set up', async () => {
    expect((await improve(heatFile().id)).json()).toEqual({ available: false, reason: 'off', job: null, result: null });
    expect((await ask(heatFile().id, { action: 'search', language: 'nl' })).statusCode).toBe(409);
  });
});

describe('improving a subtitle through Bazarr', () => {
  beforeEach(async () => {
    expect((await connectBazarr()).statusCode).toBe(200);
  });

  it('tells the player the languages and which subtitles next to the video Bazarr knows', async () => {
    const file = heatFile();
    const sub = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).get()!;
    const res = (await improve(file.id)).json();
    expect(res).toEqual({
      available: true,
      languages: [
        { code: 'nl', name: 'Dutch' },
        { code: 'en', name: 'English' },
      ],
      subtitles: [{ key: `ext-${sub.id}`, label: 'English', language: 'en' }],
      job: null,
      result: null,
    });
    expect(bazarrCalls.find((c) => c.path === '/api/movies')!.query.getAll('radarrid[]')).toEqual(['8']);
  });

  it('searches a new subtitle and reads the subtitles of the file again once Bazarr wrote it', async () => {
    const file = heatFile();
    onPatch = async (url) => {
      touch(path.join(films(), 'Heat (1995)/Heat.1995.nl.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHallo\n');
      expect(url.pathname).toBe('/api/movies/subtitles');
      return new Response(null, { status: 204 });
    };
    const res = await ask(file.id, { action: 'search', language: 'nl' });
    expect(res.statusCode).toBe(202);
    expect(res.json().job).toMatchObject({ action: 'search', state: 'running', language: 'nl' });
    expect(await finished(file.id)).toMatchObject({ state: 'done', error: null });
    const patch = bazarrCalls.find((c) => c.method === 'PATCH')!;
    expect(Object.fromEntries(patch.query)).toEqual({ language: 'nl', forced: 'False', hi: 'False', radarrid: '8' });
    const labels = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).all().map((s) => s.language).sort();
    expect(labels).toEqual(['en', 'nl']);
    // The player gets the new subtitle to switch to.
    const nl = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).all().find((s) => s.language === 'nl')!;
    const result = (await improve(file.id)).json().result;
    expect(result).toMatchObject({ key: `ext-${nl.id}`, kind: 'external', language: 'nl', delay: 0 });
    expect(result.url).toMatch(new RegExp(`^/api/subtitles/${nl.id}\\.vtt\\?v=\\d+$`));
  });

  it('searches for an episode with its Sonarr ids', async () => {
    const ep = env.ctx.db.select().from(mediaFiles).all().find((f) => f.path.endsWith('S01E02.mkv'))!;
    expect((await ask(ep.id, { action: 'search', language: 'en' })).statusCode).toBe(202);
    await finished(ep.id);
    const patch = bazarrCalls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe('/api/episodes/subtitles');
    expect(patch.query.get('seriesid')).toBe('4');
    expect(patch.query.get('episodeid')).toBe('102');
  });

  it('syncs a subtitle with the path Bazarr knows, and forgets the correction viewers saved for it', async () => {
    const file = heatFile();
    const sub = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).get()!;
    env.ctx.db.insert(subtitleDelays).values({ mediaFileId: file.id, subtitleKey: `ext-${sub.id}`, delaySec: 2.5, updatedAt: Date.now() }).run();
    expect((await ask(file.id, { action: 'sync', subtitle: `ext-${sub.id}` })).statusCode).toBe(202);
    expect(await finished(file.id)).toMatchObject({ action: 'sync', state: 'done', subtitle: 'Heat.1995.en.srt' });
    const patch = bazarrCalls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe('/api/subtitles');
    expect(Object.fromEntries(patch.query)).toEqual({ action: 'sync', language: 'en', path: '/movies/Heat (1995)/Heat.1995.en.srt', type: 'movie', id: '8', forced: 'False', hi: 'False' });
    expect(env.ctx.db.select().from(subtitleDelays).all()).toEqual([]);
    expect((await improve(file.id)).json().result).toMatchObject({ key: `ext-${sub.id}` });
  });

  it('translates a subtitle to another language, not to its own', async () => {
    const file = heatFile();
    const sub = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).get()!;
    expect((await ask(file.id, { action: 'translate', subtitle: `ext-${sub.id}`, language: 'en' })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'translate', subtitle: `ext-${sub.id}` })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'translate', subtitle: `ext-${sub.id}`, language: 'nl' })).statusCode).toBe(202);
    await finished(file.id);
    const patch = bazarrCalls.find((c) => c.method === 'PATCH')!;
    expect(patch.query.get('action')).toBe('translate');
    expect(patch.query.get('language')).toBe('nl');
  });

  it('waits for the job Bazarr 1.5 and later queue, and only then reads the subtitles again', async () => {
    const file = heatFile();
    queue = [{ job_id: 7, job_name: 'Searching subtitles', status: 'completed' }];
    let job!: { job_id: number; job_name: string; status: string };
    onPatch = async () => {
      // Bazarr answers at once and does the work later in its queue.
      job = { job_id: 8, job_name: 'Searching subtitles', status: 'pending' };
      queue!.push(job);
      return new Response(null, { status: 204 });
    };
    expect((await ask(file.id, { action: 'search', language: 'nl' })).statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 50));
    expect((await improve(file.id)).json().job.state).toBe('running');
    job.status = 'running';
    await new Promise((r) => setTimeout(r, 30));
    expect((await improve(file.id)).json().job.state).toBe('running');
    touch(path.join(films(), 'Heat (1995)/Heat.1995.nl.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHallo\n');
    job.status = 'completed';
    expect(await finished(file.id)).toMatchObject({ state: 'done', error: null });
    const nl = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).all().find((s) => s.language === 'nl')!;
    expect((await improve(file.id)).json().result).toMatchObject({ key: `ext-${nl.id}` });
  });

  it("does not wait on another video's search that was already waiting in Bazarr", async () => {
    const file = heatFile();
    // Another video's search sits in Bazarr's queue; ours runs at once and leaves no job behind.
    queue = [{ job_id: 5, job_name: 'Searching subtitles', status: 'pending' }];
    onPatch = async () => new Response(null, { status: 204 });
    expect((await ask(file.id, { action: 'search', language: 'nl' })).statusCode).toBe(202);
    expect(await finished(file.id)).toMatchObject({ state: 'done', error: null });
    expect(queue[0]!.status).toBe('pending');
  });

  it('forgets finished jobs after a while, not only when that video is asked about again', async () => {
    const file = heatFile();
    const ep = env.ctx.db.select().from(mediaFiles).all().filter((f) => f.episodeId)[0]!;
    expect((await ask(file.id, { action: 'search', language: 'nl' })).statusCode).toBe(202);
    await finished(file.id);
    expect(env.ctx.bazarr.remembered()).toBe(1);
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60_000;
    try {
      expect(env.ctx.bazarr.remembered()).toBe(0);
      expect((await ask(ep.id, { action: 'search', language: 'nl' })).statusCode).toBe(202);
      await finished(ep.id);
      expect(env.ctx.bazarr.remembered()).toBe(1);
    } finally {
      Date.now = realNow;
    }
  });

  it('says so when the job in Bazarr fails, and follows a sync job by its subtitle path', async () => {
    const file = heatFile();
    const sub = env.ctx.db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).get()!;
    queue = [{ job_id: 3, job_name: 'Syncing /movies/Other/Other.en.srt', status: 'running' }];
    onPatch = async () => {
      queue!.push({ job_id: 4, job_name: 'Syncing /movies/Heat (1995)/Heat.1995.en.srt', status: 'failed' });
      return new Response(null, { status: 204 });
    };
    expect((await ask(file.id, { action: 'sync', subtitle: `ext-${sub.id}` })).statusCode).toBe(202);
    expect(await finished(file.id)).toMatchObject({ state: 'failed', error: 'Bazarr could not do it. Its log says why.' });
  });

  it('says what went wrong in Bazarr, and allows one action per video at a time', async () => {
    const file = heatFile();
    let release!: () => void;
    onPatch = () => new Promise((resolve) => (release = () => resolve(new Response('No subtitles found', { status: 500 }))));
    expect((await ask(file.id, { action: 'search', language: 'nl' })).statusCode).toBe(202);
    expect((await ask(file.id, { action: 'search', language: 'en' })).statusCode).toBe(409);
    release();
    expect(await finished(file.id)).toMatchObject({ state: 'failed', error: 'Bazarr: No subtitles found' });
  });

  it('checks what the player asks for', async () => {
    const file = heatFile();
    expect((await ask(file.id, { action: 'search' })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'search', language: 'de' })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'sync' })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'sync', subtitle: 'ext-99999' })).statusCode).toBe(404);
    expect((await ask(file.id, { action: 'wipe', language: 'nl' })).statusCode).toBe(400);
    expect((await ask(file.id, { action: 'search', language: 'nl', path: '/etc/passwd' })).statusCode).toBe(400);
    expect(bazarrCalls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('answers like a missing file for a viewer without access, and not when signed out', async () => {
    const file = heatFile();
    const anna = await createUser(env.app, admin, 'anna');
    await env.app.inject({ method: 'PUT', url: `/api/users/${anna.id}`, headers: { cookie: admin }, payload: { libraryIds: [file.libraryId + 1000] } });
    expect((await improve(file.id, anna.cookie)).statusCode).toBe(404);
    expect((await ask(file.id, { action: 'search', language: 'nl' }, anna.cookie)).statusCode).toBe(404);
    expect((await env.app.inject({ url: `/api/media/${file.id}/subtitles/improve` })).statusCode).toBe(401);
  });

  it('limits how often one person asks', async () => {
    const file = heatFile();
    const ep = env.ctx.db.select().from(mediaFiles).all().filter((f) => f.episodeId);
    const all = [file, ...ep];
    let status = 0;
    for (let i = 0; i < 11; i++) {
      const target = all[i % all.length];
      await finished(target.id).catch(() => undefined);
      status = (await ask(target.id, { action: 'search', language: 'nl' })).statusCode;
      if (i < 10) expect(status).toBe(202);
      await finished(target.id);
    }
    expect(status).toBe(429);
  });

  it('says Bazarr does not know a video Radarr does not have', async () => {
    touch(path.join(films(), 'Alien (1979)/Alien.1979.mkv'), 'x'.repeat(100));
    await env.ctx.scans.enqueue(heatFile().libraryId);
    await env.ctx.scans.whenIdle();
    const alien = env.ctx.db.select().from(mediaFiles).all().find((f) => f.path.includes('Alien'))!;
    expect((await improve(alien.id)).json()).toMatchObject({ available: false, reason: 'unknown' });
    expect((await ask(alien.id, { action: 'search', language: 'nl' })).statusCode).toBe(404);
    expect(fs.existsSync(alien.path)).toBe(true);
  });
});
