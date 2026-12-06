import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, fakeProbe, setupAdmin, touch, type TestEnv } from './helpers.js';
import { mediaFiles } from '../src/db/schema.js';
import { jpegSize, thumbnailArgs, ThumbnailMaker, ThumbnailsStopped, ThumbnailStore, thumbnailVersion, type ThumbnailHooks } from '../src/services/thumbnails.js';
import { castPath } from '../src/services/cast.js';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** A 16:9 video of `seconds` with a keyframe every 2 s. */
function video(dir: string, seconds: number, name = 'movie.mp4'): string {
  const out = path.join(dir, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=10:duration=${seconds}`, '-c:v', 'libx264', '-g', '20', out]);
  return out;
}

describe('preview picture arguments', () => {
  it('read only keyframes on one thread, from local files only', () => {
    const args = thumbnailArgs('/media/a.mkv', '/data/%d.jpg');
    expect(args.slice(0, args.indexOf('-i'))).toEqual(expect.arrayContaining(['-skip_frame', 'nokey', '-threads', '1', '-protocol_whitelist', 'file']));
    expect(args.join(' ')).toContain('fps=1/10:round=down');
    expect(args.join(' ')).toContain('tile=10x10');
  });

  it('read the size of a JPEG', () => {
    expect(jpegSize(Buffer.from('not a picture'))).toBeNull();
  });

  it('may be fetched by a Chromecast and the direct port with the file’s token', () => {
    expect(castPath('/api/media/5/thumbnails')).toEqual({ fileId: 5 });
    expect(castPath('/api/media/5/thumbnails/2.jpg')).toEqual({ fileId: 5 });
    expect(castPath('/api/media/5/thumbnails/../x')).toBeNull();
  });
});

describe.skipIf(!hasFfmpeg)('making preview pictures with FFmpeg', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velyx-thumbs-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('packs one picture every 10 seconds into sheets, with the size of one picture', async () => {
    const input = video(dir, 45);
    const store = new ThumbnailStore('ffmpeg', path.join(dir, 'thumbs'));
    const file = { size: 1000, mtimeMs: 2000.6, durationSec: 45 };
    expect(store.ready(3, file)).toBe(false);
    const index = await store.make(3, file, input);
    expect(index).toEqual({ interval: 10, width: 240, height: 134, columns: 10, rows: 10, count: 4, sheets: 1 });
    expect(store.ready(3, file)).toBe(true);
    expect(store.index(3, file)).toEqual(index);
    const sheet = store.sheet(3, thumbnailVersion(file), 0)!;
    expect(jpegSize(fs.readFileSync(sheet))).toEqual({ width: 2400, height: 1340 });
    expect(store.sheet(3, thumbnailVersion(file), 1)).toBeNull();
    expect(store.sheet(3, '../x', 0)).toBeNull();
    // A changed file has no pictures until they are made again; then the old ones are gone.
    const changed = { ...file, mtimeMs: 3000 };
    expect(store.ready(3, changed)).toBe(false);
    await store.make(3, changed, input);
    expect(fs.readdirSync(path.join(dir, 'thumbs', '3'))).toEqual([thumbnailVersion(changed)]);
  });

  it('stops when asked, leaving nothing behind', async () => {
    const input = video(dir, 30);
    const store = new ThumbnailStore('ffmpeg', path.join(dir, 'thumbs'));
    const controller = new AbortController();
    const run = store.make(4, { size: 1, mtimeMs: 1, durationSec: 30 }, input, controller.signal);
    controller.abort();
    expect(await run.catch((e: unknown) => e)).toBeInstanceOf(ThumbnailsStopped);
    expect(fs.readdirSync(path.join(dir, 'thumbs'))).toEqual([]);
  });

  it('removes the pictures of files that left the library and of older versions', async () => {
    const thumbs = path.join(dir, 'thumbs');
    for (const p of ['1/10-1', '1/10-2', '2/5-5', '.9-1-1.99999.tmp']) fs.mkdirSync(path.join(thumbs, p), { recursive: true });
    const store = new ThumbnailStore('ffmpeg', thumbs);
    expect(await store.prune(new Map([[1, '10-2']]))).toBe(1);
    expect(fs.readdirSync(thumbs)).toEqual(['1']);
    expect(fs.readdirSync(path.join(thumbs, '1'))).toEqual(['10-2']);
  });
});

describe.skipIf(!hasFfmpeg)('preview picture requests', () => {
  let env: TestEnv;
  let admin: string;
  let file: typeof mediaFiles.$inferSelect;
  beforeEach(async () => {
    env = await createTestEnv({ prober: async () => fakeProbe({ container: 'mp4', durationSec: 45 }) });
    admin = await setupAdmin(env.app);
    fs.mkdirSync(path.join(env.mediaDir, 'movies'), { recursive: true });
    video(path.join(env.mediaDir, 'movies'), 45, 'Heat (1995).mp4');
    await addLibrary(env, admin, 'movies', 'movies');
    file = env.ctx.db.select().from(mediaFiles).get()!;
  });
  afterEach(() => env.cleanup());

  const get = (url: string, cookie = admin) => env.app.inject({ url, headers: { cookie } });

  it('say they are not ready yet, then give the sheets', async () => {
    expect((await get(`/api/media/${file.id}/thumbnails`)).json()).toEqual({ ready: false });
    expect((await get(`/api/media/${file.id}/thumbnails/0.jpg`)).statusCode).toBe(404);
    await env.ctx.thumbnails.store.make(file.id, file, path.join(env.mediaDir, 'movies', 'Heat (1995).mp4'));
    const index = (await get(`/api/media/${file.id}/thumbnails`)).json();
    expect(index).toMatchObject({ ready: true, interval: 10, columns: 10, rows: 10, count: 4, sheets: 1, width: 240 });
    expect(index.urls).toEqual([`/api/media/${file.id}/thumbnails/0.jpg?v=${thumbnailVersion(file)}`]);
    const sheet = await get(index.urls[0]);
    expect(sheet.statusCode).toBe(200);
    expect(sheet.headers['content-type']).toBe('image/jpeg');
    expect(sheet.headers['cache-control']).toContain('immutable');
    expect((await get(`/api/media/${file.id}/thumbnails/0.jpg?v=1-1`)).statusCode).toBe(404);
    expect((await get(`/api/media/${file.id}/thumbnails/0.jpg?v=x`)).statusCode).toBe(400);
    expect((await get(`/api/media/${file.id}/thumbnails/0.jpg?other=1`)).statusCode).toBe(400);
    // A changed file: the old pictures are not offered.
    env.ctx.db.update(mediaFiles).set({ mtimeMs: file.mtimeMs + 5000 }).where(eq(mediaFiles.id, file.id)).run();
    expect((await get(`/api/media/${file.id}/thumbnails`)).json()).toEqual({ ready: false });
    expect((await get(index.urls[0])).statusCode).toBe(404);
  });

  it('are given to a Chromecast and the direct port with the cast token of that file only', async () => {
    await env.ctx.thumbnails.store.make(file.id, file, path.join(env.mediaDir, 'movies', 'Heat (1995).mp4'));
    const cast = await env.app.inject({ method: 'POST', url: '/api/cast/session', headers: { cookie: admin }, payload: { fileId: file.id } });
    expect(cast.statusCode).toBe(200);
    const token = encodeURIComponent(cast.json().token);
    const index = await env.app.inject({ url: `/api/media/${file.id}/thumbnails?cast=${token}` });
    expect(index.statusCode).toBe(200);
    expect(index.json()).toMatchObject({ ready: true, sheets: 1 });
    const sheet = await env.app.inject({ url: `${index.json().urls[0]}&cast=${token}` });
    expect(sheet.statusCode).toBe(200);
    expect(sheet.headers['content-type']).toBe('image/jpeg');
    // Not for another file, and not with a broken token.
    expect((await env.app.inject({ url: `/api/media/${file.id + 1}/thumbnails?cast=${token}` })).statusCode).toBe(401);
    expect((await env.app.inject({ url: `/api/media/${file.id}/thumbnails?cast=${token}x` })).statusCode).toBe(401);
  });

  it('are never made while the subtitles of a file are read ahead, and the other way round', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const maker = env.ctx.thumbnails;
    Object.defineProperty(maker, 'store', { value: { ready: () => false, prune: async () => 0, make: async () => { await held; return {} as never; } } });
    // Inside the maintenance window, so only the other read can keep the prefetcher waiting.
    env.ctx.settings.update(new Date().getHours() < 12 ? { maintenanceStart: '00:00', maintenanceEnd: '12:00' } : { maintenanceStart: '12:00', maintenanceEnd: '00:00' });
    const running = maker.step();
    expect(maker.busy).toBe(true);
    // The subtitle prefetcher of the server sees the pictures being made and waits.
    expect(await env.ctx.subtitlePrefetch.step()).toBe('other');
    expect(env.ctx.subtitlePrefetch.status().waitingFor).toBe('other');
    release();
    expect(await running).toBe('done');
    expect(await env.ctx.subtitlePrefetch.step()).not.toBe('other');
  });

  it('are only for signed-in viewers who may see the library', async () => {
    await env.ctx.thumbnails.store.make(file.id, file, path.join(env.mediaDir, 'movies', 'Heat (1995).mp4'));
    expect((await env.app.inject({ url: `/api/media/${file.id}/thumbnails` })).statusCode).toBe(401);
    expect((await env.app.inject({ url: `/api/media/${file.id}/thumbnails/0.jpg` })).statusCode).toBe(401);
    const user = await createUser(env.app, admin, 'guest');
    const other = await addLibrary(env, admin, 'movies', 'other');
    await env.app.inject({ method: 'PUT', url: `/api/users/${user.id}`, headers: { cookie: admin }, payload: { libraryIds: [other.id] } });
    expect((await get(`/api/media/${file.id}/thumbnails`, user.cookie)).statusCode).toBe(404);
    expect((await get(`/api/media/${file.id}/thumbnails/0.jpg`, user.cookie)).statusCode).toBe(404);
  });

  it('moves a file someone plays to the front of the queue', async () => {
    touch(path.join(env.mediaDir, 'movies', 'Arrival (2016).mp4'));
    await env.ctx.scans.enqueue((await env.app.inject({ url: '/api/libraries', headers: { cookie: admin } })).json().libraries[0].id);
    await env.ctx.scans.whenIdle();
    const arrival = env.ctx.db.select().from(mediaFiles).where(eq(mediaFiles.path, path.join(env.mediaDir, 'movies', 'Arrival (2016).mp4'))).get()!;
    // Heat is the older file; playing it puts it first.
    env.ctx.db.update(mediaFiles).set({ addedAt: 1 }).where(eq(mediaFiles.id, file.id)).run();
    const made: number[] = [];
    const maker = new ThumbnailMaker(env.ctx.db, { ready: () => false, prune: async () => 0, make: async (id: number) => { made.push(id); return {} as never; } }, { enabled: () => true, busy: () => null, inWindow: () => true, outsideWindow: () => true });
    Object.defineProperty(env.ctx, 'thumbnails', { value: maker });
    expect((await env.app.inject({ method: 'POST', url: `/api/media/${file.id}/playback`, headers: { cookie: admin }, payload: {} })).statusCode).toBe(200);
    await maker.step();
    expect(made).toEqual([file.id]);
    await maker.step();
    expect(made).toEqual([file.id, arrival.id]);
  });

  it('can be turned off in the settings, which show how many files are left', async () => {
    const view = (await get('/api/admin/settings')).json();
    expect(view).toMatchObject({ thumbnails: true, thumbnailsStatus: { enabled: true, pending: 1 } });
    const put = (payload: object, cookie = admin) => env.app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie }, payload });
    expect((await put({ thumbnails: 'no' })).statusCode).toBe(400);
    expect((await put({ thumbnails: false })).json()).toMatchObject({ thumbnails: false, thumbnailsStatus: { enabled: false } });
    const user = await createUser(env.app, admin, 'viewer');
    expect((await put({ thumbnails: true }, user.cookie)).statusCode).toBe(403);
  });
});

describe('preview picture maker', () => {
  let env: TestEnv;
  let admin: string;
  let clock: number;
  let busy: 'playback' | 'scan' | null;
  let enabled: boolean;
  let inWindow: boolean;
  let outside: boolean;
  let other: boolean;
  let holdNext: boolean;
  let failNext: boolean;
  const made = new Map<number, string>();
  const calls: number[] = [];

  const store = {
    ready: (id: number, f: { size: number; mtimeMs: number }) => made.get(id) === thumbnailVersion(f),
    prune: async () => 0,
    make: async (id: number, f: { size: number; mtimeMs: number }, _input: string, signal?: AbortSignal) => {
      calls.push(id);
      if (failNext) {
        failNext = false;
        throw new Error('broken file');
      }
      if (holdNext) {
        holdNext = false;
        await new Promise<void>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new ThumbnailsStopped())));
      }
      made.set(id, thumbnailVersion(f));
      return {} as never;
    },
  };
  const hooks = (over: Partial<ThumbnailHooks> = {}): ThumbnailHooks => ({ enabled: () => enabled, busy: () => busy, otherWork: () => other, inWindow: () => inWindow, outsideWindow: () => outside, quietMs: 15 * 60_000, checkMs: 5, now: () => clock, ...over });

  beforeEach(async () => {
    env = await createTestEnv({ prober: async (f) => fakeProbe(path.basename(f).startsWith('Radio') ? { videoCodec: null } : {}) });
    admin = await setupAdmin(env.app);
    for (const name of ['Heat (1995).mkv', 'Arrival (2016).mkv', 'Radio (2001).mkv']) touch(path.join(env.mediaDir, 'movies', name));
    await addLibrary(env, admin, 'movies', 'movies');
    env.ctx.db.update(mediaFiles).set({ addedAt: Date.now() + 1000 }).where(eq(mediaFiles.id, id('Heat (1995).mkv'))).run();
    clock = 1_000_000;
    busy = null;
    enabled = true;
    inWindow = false;
    outside = true;
    other = false;
    holdNext = false;
    failNext = false;
    made.clear();
    calls.length = 0;
  });
  afterEach(() => env.cleanup());

  function id(name: string): number {
    return env.ctx.db.select().from(mediaFiles).where(eq(mediaFiles.path, path.join(env.mediaDir, 'movies', name))).get()!.id;
  }

  it('waits until nobody has watched for a while, then makes them newest first (only for video)', async () => {
    const m = new ThumbnailMaker(env.ctx.db, store, hooks());
    busy = 'playback';
    expect(await m.step()).toBe('playback');
    busy = null;
    clock += 10 * 60_000;
    expect(await m.step()).toBe('quiet');
    clock += 5 * 60_000;
    expect(m.status()).toMatchObject({ enabled: true, pending: 2, waitingFor: 'quiet' });
    expect(await m.step()).toBe('done');
    expect(await m.step()).toBe('done');
    expect(calls).toEqual([id('Heat (1995).mkv'), id('Arrival (2016).mkv')]);
    expect(await m.step()).toBe('empty');
  });

  it('works in the window at once, only there when outside is off, and never next to another read', async () => {
    outside = false;
    const m = new ThumbnailMaker(env.ctx.db, store, hooks());
    expect(await m.step()).toBe('window');
    inWindow = true;
    other = true;
    expect(await m.step()).toBe('other');
    other = false;
    expect(await m.step()).toBe('done');
    enabled = false;
    expect(await m.step()).toBe('off');
    enabled = true;
    busy = 'scan';
    expect(await m.step()).toBe('scan');
  });

  it('stops the file it reads when someone starts watching, and makes it later', async () => {
    const m = new ThumbnailMaker(env.ctx.db, store, hooks({ quietMs: 0 }));
    holdNext = true;
    const running = m.step();
    await new Promise((r) => setTimeout(r, 20));
    expect(m.status().running).toBe(true);
    busy = 'playback';
    expect(await running).toBe('stopped');
    busy = null;
    expect(await m.step()).toBe('done');
    expect(calls).toEqual([id('Heat (1995).mkv'), id('Heat (1995).mkv')]);
  });

  it('does not try a broken file again until it changes, and makes a changed file again', async () => {
    const m = new ThumbnailMaker(env.ctx.db, store, hooks({ quietMs: 0 }));
    failNext = true;
    expect(await m.step()).toBe('failed');
    expect(await m.step()).toBe('done');
    expect(await m.step()).toBe('empty');
    env.ctx.db.update(mediaFiles).set({ mtimeMs: 5 }).where(eq(mediaFiles.id, id('Heat (1995).mkv'))).run();
    env.ctx.db.update(mediaFiles).set({ mtimeMs: 6 }).where(eq(mediaFiles.id, id('Arrival (2016).mkv'))).run();
    expect(m.status().pending).toBe(2);
    expect(await m.step()).toBe('done');
    expect(await m.step()).toBe('done');
    expect(calls.slice(2)).toEqual([id('Heat (1995).mkv'), id('Arrival (2016).mkv')]);
  });

  it('cleans up the pictures of files that left the library', async () => {
    const thumbs = path.join(env.dir, 'thumbs');
    const real = new ThumbnailStore('ffmpeg', thumbs);
    const heat = env.ctx.db.select().from(mediaFiles).where(eq(mediaFiles.id, id('Heat (1995).mkv'))).get()!;
    fs.mkdirSync(path.join(thumbs, String(heat.id), thumbnailVersion(heat)), { recursive: true });
    fs.mkdirSync(path.join(thumbs, '9999', '1-1'), { recursive: true });
    const m = new ThumbnailMaker(env.ctx.db, real, hooks());
    expect(await m.prune()).toBe(1);
    expect(fs.readdirSync(thumbs)).toEqual([String(heat.id)]);
  });
});
