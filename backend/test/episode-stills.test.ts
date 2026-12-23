import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addLibrary, createTestEnv, createUser, rescan, setupAdmin, type TestEnv } from './helpers.js';
import { createMockTmdb, type MockTmdb } from './tmdb-mock.js';
import { shows } from '../src/db/schema.js';
import { createFfprobe } from '../src/services/probe.js';
import { castPath } from '../src/services/cast.js';
import { isValidImageRequest } from '../src/services/images.js';
import { ownStillPath, parseOwnStill, pictureQuality, stillArgs } from '../src/services/episode-stills.js';
import { jpegSize } from '../src/services/thumbnails.js';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const file = { id: 7, size: 1000, mtimeMs: 2000.6, durationSec: 2820, videoCodec: 'h264' };

describe('the picture path of an episode TMDB has no still of', () => {
  it('names the file and its version, in a form the image route takes and TMDB never uses', () => {
    const p = ownStillPath([file])!;
    expect(p).toBe('/episode-7-1000-2000.jpg');
    expect(isValidImageRequest('w300', p.slice(1))).toBe(true);
    expect(castPath(`/api/images/w780${p}`)).toBe('image');
    expect(parseOwnStill(p.slice(1))).toEqual({ fileId: 7, version: '1000-2000' });
    expect(parseOwnStill('1dgFAsajUpUT7DLXgAxHb9GyXHH.jpg')).toBeNull();
    expect(parseOwnStill('episode-7-../x.jpg')).toBeNull();
  });

  it('is none without a file that has a picture', () => {
    expect(ownStillPath([])).toBeNull();
    expect(ownStillPath([{ ...file, videoCodec: null }])).toBeNull();
    expect(ownStillPath([{ ...file, durationSec: null }])).toBeNull();
    expect(ownStillPath([{ ...file, videoCodec: null }, { ...file, id: 8 }])).toBe('/episode-8-1000-2000.jpg');
  });
});

describe('choosing the picture', () => {
  const grey = (f: (i: number) => number) => Uint8Array.from({ length: 576 }, (_, i) => f(i));

  it('passes over black, white, one colour and a small title on black', () => {
    expect(pictureQuality(grey(() => 0)).good).toBe(false);
    expect(pictureQuality(grey(() => 16)).good).toBe(false);
    expect(pictureQuality(grey(() => 250)).good).toBe(false);
    expect(pictureQuality(grey(() => 120)).good).toBe(false);
    expect(pictureQuality(grey((i) => (i % 40 === 0 ? 235 : 16))).good).toBe(false);
    expect(pictureQuality(grey((i) => 40 + (i % 160))).good).toBe(true);
  });

  it('reads one keyframe from local files only, and tone maps HDR after scaling down', () => {
    const args = stillArgs('/media/a.mkv', 423, '/c/l.jpg', '/c/s.jpg', 'TONEMAP');
    expect(args.slice(0, args.indexOf('-i')).join(' ')).toContain('-noaccurate_seek -ss 423.000 -skip_frame nokey');
    expect(args.slice(0, args.indexOf('-i'))).toEqual(expect.arrayContaining(['-protocol_whitelist', 'file']));
    expect(args[args.indexOf('-filter_complex') + 1]).toMatch(/^\[0:v:0\]scale=.*1280.*,TONEMAP,split=3/);
    expect(stillArgs('/media/a.mkv', 1, 'l', 's', null).join(' ')).not.toContain('TONEMAP');
  });
});

describe.skipIf(!hasFfmpeg)('pictures from the episode itself (real FFmpeg)', () => {
  let env: TestEnv;
  let tmdb: MockTmdb;
  let admin: string;
  afterEach(() => env.cleanup());

  /** 40 s: black for the first `black` seconds, then a test picture. */
  function video(name: string, black: number, size = '1920x1080') {
    const out = path.join(env.mediaDir, 'tv', 'Breaking Bad', 'Season 01', name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${size}:rate=2:duration=40`,
      '-vf', `drawbox=color=black:t=fill:enable='lt(t,${black})'`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '4', out,
    ]);
    return out;
  }
  async function start(stills: Record<number, string | null>) {
    tmdb = createMockTmdb();
    tmdb.seasons[1] = Object.entries(stills).map(([n, still]) => ({ n: Number(n), air: '2008-01-20', still }));
    env = await createTestEnv({ tmdbKey: 'test-key', fetchImpl: tmdb.fetch, prober: createFfprobe('ffprobe') });
    admin = await setupAdmin(env.app);
  }
  const get = (url: string, cookie = admin) => env.app.inject({ url, headers: { cookie } });
  const season = async () => (await get(`/api/shows/${env.ctx.db.select().from(shows).get()!.id}/seasons/1`)).json().episodes as { id: number; stillPath: string | null }[];
  const stored = () => fs.readdirSync(env.ctx.stills.dir).sort();

  it('fills in only what TMDB does not have, skips the black part, and TMDB’s still wins once it is there', async () => {
    await start({ 1: '/still-1-1.jpg', 2: null });
    video('Breaking.Bad.S01E01.mkv', 0, '320x180');
    video('Breaking.Bad.S01E02.mkv', 12);
    const lib = await addLibrary(env, admin, 'shows', 'tv');
    const [one, two] = await season();
    expect(one!.stillPath).toBe('/still-1-1.jpg');
    expect(two!.stillPath).toMatch(/^\/episode-\d+-\d+-\d+\.jpg$/);
    // The next episode of the first one shows the same picture.
    expect((await get(`/api/episodes/${one!.id}`)).json().next.stillPath).toBe(two!.stillPath);

    // Asked at the same time in several sizes: made once, kept in two.
    const [small, large] = await Promise.all(['w300', 'w1280'].map((s) => get(`/api/images/${s}${two!.stillPath}`)));
    expect([small!.statusCode, large!.statusCode]).toEqual([200, 200]);
    expect(small!.headers['content-type']).toBe('image/jpeg');
    expect(small!.headers['cache-control']).toContain('immutable');
    expect(jpegSize(small!.rawPayload)).toEqual({ width: 500, height: 280 });
    expect(jpegSize(large!.rawPayload)).toEqual({ width: 1280, height: 720 });
    expect(stored()).toHaveLength(2);
    // 15 % and 25 % in is black; the picture kept is not.
    const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(env.ctx.stills.dir, stored().find((n) => n.includes('small'))!), '-vf', 'scale=32:18,format=gray', '-f', 'rawvideo', '-']);
    expect(pictureQuality(grey).good).toBe(true);

    tmdb.seasons[1]![1]!.still = '/still-1-2.jpg';
    await rescan(env, lib.id, true);
    expect((await season())[1]!.stillPath).toBe('/still-1-2.jpg');
  }, 30_000);

  it('gives the picture only to who may see the episode', async () => {
    await start({ 1: null });
    video('Breaking.Bad.S01E01.mkv', 0, '320x180');
    const lib = await addLibrary(env, admin, 'shows', 'tv');
    const [ep] = await season();
    const url = `/api/images/w300${ep!.stillPath}`;
    const viewer = await createUser(env.app, admin, 'viewer');
    expect((await get(url, viewer.cookie)).statusCode).toBe(200);
    env.ctx.access.setGrants(viewer.id, []);
    expect((await get(url, viewer.cookie)).statusCode).toBe(404);
    env.ctx.access.setGrants(viewer.id, [lib.id]);
    expect((await get(url, viewer.cookie)).statusCode).toBe(200);
    expect((await env.app.inject({ url })).statusCode).toBe(401);
    // Another version, or a file that is not there: nothing.
    expect((await get('/api/images/w300/episode-1-1-1.jpg')).statusCode).toBe(404);
    expect((await get('/api/images/w300/episode-999-1-1.jpg')).statusCode).toBe(404);
  }, 30_000);

  it('leaves the placeholder when there is nothing to see, and does not keep trying', async () => {
    await start({ 1: null });
    video('Breaking.Bad.S01E01.mkv', 60, '320x180');
    await addLibrary(env, admin, 'shows', 'tv');
    const url = `/api/images/w300${(await season())[0]!.stillPath}`;
    expect((await get(url)).statusCode).toBe(404);
    expect(stored()).toEqual([]);
    const before = Date.now();
    expect((await get(url)).statusCode).toBe(404);
    expect(Date.now() - before).toBeLessThan(100);
  }, 30_000);

  it('makes a new picture for a replaced file and forgets the old one; a drive that is away is only asked again', async () => {
    await start({ 1: null });
    const out = video('Breaking.Bad.S01E01.mkv', 0, '320x180');
    const lib = await addLibrary(env, admin, 'shows', 'tv');
    const first = (await season())[0]!.stillPath!;
    fs.renameSync(out, `${out}.away`);
    expect((await get(`/api/images/w300${first}`)).statusCode).toBe(404);
    fs.renameSync(`${out}.away`, out);
    expect((await get(`/api/images/w300${first}`)).statusCode).toBe(200);

    video('Breaking.Bad.S01E01.mkv', 0, '640x360');
    await rescan(env, lib.id);
    const second = (await season())[0]!.stillPath!;
    expect(second).not.toBe(first);
    expect((await get(`/api/images/w300${second}`)).statusCode).toBe(200);
    expect((await get(`/api/images/w300${first}`)).statusCode).toBe(404);
    await env.ctx.stills.prune();
    expect(stored()).toEqual([`${second.slice('/episode-'.length, -4)}-large.jpg`, `${second.slice('/episode-'.length, -4)}-small.jpg`]);
  }, 30_000);

  it('stands in under Continue watching only when the show has no backdrop either', async () => {
    await start({ 1: null });
    video('Breaking.Bad.S01E01.mkv', 0, '320x180');
    await addLibrary(env, admin, 'shows', 'tv');
    const [ep] = await season();
    await env.app.inject({ method: 'POST', url: '/api/progress', headers: { cookie: admin }, payload: { episodeId: ep!.id, positionSec: 32, durationSec: 40 } });
    const picture = async () => (await get('/api/home')).json().continueWatching[0].imagePath;
    env.ctx.db.update(shows).set({ backdropPath: '/backdrop.jpg' }).run();
    expect(await picture()).toBe('/backdrop.jpg');
    env.ctx.db.update(shows).set({ backdropPath: null }).run();
    expect(await picture()).toBe(ep!.stillPath);
  }, 30_000);
});
