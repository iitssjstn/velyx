import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { musicAlbums, musicRequests } from '../src/db/schema.js';
import { mbidOf, tagsOf } from '../src/services/music-tags.js';
import { literal, phrase, topGenre } from '../src/services/musicbrainz.js';
import { LIDARR_UNKNOWN } from '../src/services/lidarr.js';
import { coverAllowed, fetchCover } from '../src/routes/music-connections.js';

const NEON = '11111111-1111-4111-8111-111111111111';
const LUNAR = '22222222-2222-4222-8222-222222222222';
const GLASS = '33333333-3333-4333-8333-333333333333';
const MIRA = '44444444-4444-4444-8444-444444444444';
const WANTED = '55555555-5555-4555-8555-555555555555';
const WANTED_ARTIST = '66666666-6666-4666-8666-666666666666';
const SINGLE_HTTP = '77777777-7777-4777-8777-777777777771';
const SINGLE_BARE = '77777777-7777-4777-8777-777777777772';
const IN_LIDARR = '77777777-7777-4777-8777-777777777773';
const FRESH = '88888888-8888-4888-8888-888888888881';
const FRESH_ARTIST = '88888888-8888-4888-8888-888888888882';
const KEY = 'lidarr-api-key-1234567890';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

const COVER = `/api/music/requests/cover?url=${encodeURIComponent('https://coverartarchive.org/release/x/front.jpg')}`;

describe('MusicBrainz helpers (pure)', () => {
  it('reads MusicBrainz ids from tags however the format writes them', () => {
    const file = '/music/A/B/01 - C.flac';
    const vorbis = tagsOf({ format: { tags: { MUSICBRAINZ_RELEASEGROUPID: NEON.toUpperCase(), MUSICBRAINZ_ALBUMARTISTID: `${LUNAR}; ${MIRA}` } } }, file, '/music');
    expect(vorbis).toMatchObject({ releaseGroupId: NEON, albumArtistMbid: LUNAR });
    const id3 = tagsOf({ format: { tags: { 'MusicBrainz Release Group Id': NEON } } }, file, '/music');
    expect(id3.releaseGroupId).toBe(NEON);
    expect(tagsOf({ format: {} }, file, '/music')).toMatchObject({ releaseGroupId: null, albumArtistMbid: null });
    expect(mbidOf('not an id')).toBeNull();
  });

  it('fetches covers only from the known picture hosts over https', () => {
    expect(coverAllowed('https://coverartarchive.org/release/x/front.jpg')).toBe(true);
    expect(coverAllowed('https://ia800.us.archive.org/1/x.jpg')).toBe(true);
    expect(coverAllowed('https://imagecache.lidarr.audio/v1/x.jpg')).toBe(true);
    expect(coverAllowed('http://coverartarchive.org/x.jpg')).toBe(false);
    expect(coverAllowed('https://coverartarchive.org:8443/x.jpg')).toBe(false);
    expect(coverAllowed('https://user:pw@coverartarchive.org/x.jpg')).toBe(false);
    expect(coverAllowed('https://evilarchive.org/x.jpg')).toBe(false);
    expect(coverAllowed('https://192.168.1.2/x.jpg')).toBe(false);
    expect(coverAllowed(null)).toBe(false);
  });

  it('takes search text literally for MusicBrainz', () => {
    expect(literal('AC/DC: Back (in) Black?')).toBe('AC\\/DC\\: Back \\(in\\) Black\\?');
    expect(literal('Rock && Roll || more')).toBe('Rock \\&\\& Roll \\|\\| more');
  });

  it('quotes search words and picks the genre most people gave', () => {
    expect(phrase('Say "Hi" \\o/')).toBe('"Say \\"Hi\\" \\\\o/"');
    expect(topGenre([{ name: 'pop', count: 1 }, { name: 'synthwave', count: 4 }])).toBe('Synthwave');
    expect(topGenre([])).toBeNull();
  });
});

let env: TestEnv;
let admin: string;
let calls: Array<{ method: string; url: string; body?: unknown; agent?: string | null }> = [];
let lidarrAlbums: Array<Record<string, unknown>> = [];
let queue: Array<Record<string, unknown>> = [];
/** Whether Lidarr's metadata server knows the new single yet (MusicBrainz always does). */
let lidarrKnowsFresh = false;

const lookup = {
  foreignAlbumId: WANTED,
  title: 'Midnight Static',
  releaseDate: '2021-06-01T00:00:00Z',
  albumType: 'Album',
  images: [{ coverType: 'cover', remoteUrl: 'https://coverartarchive.org/release/x/front.jpg' }],
  artist: { foreignArtistId: WANTED_ARTIST, artistName: 'Static Bloom' },
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const fakeFetch = async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  calls.push({ method, url: input, body: init?.body ? JSON.parse(String(init.body)) : undefined, agent: headers.get('user-agent') });
  if (url.host === 'lidarr.local:8686') {
    if (headers.get('x-api-key') !== KEY) return new Response(null, { status: 401 });
    const p = url.pathname.replace('/api/v1/', '');
    if (p === 'system/status') return json({ version: '2.9.6' });
    if (p === 'qualityprofile') return json([{ id: 1, name: 'Lossless' }]);
    if (p === 'metadataprofile') return json([{ id: 2, name: 'Standard' }]);
    if (p === 'rootfolder') return json([{ path: '/music', freeSpace: 1e12 }]);
    if (p === 'album/lookup') {
      const term = url.searchParams.get('term') ?? '';
      if (term === `lidarr:${WANTED}` || /static/i.test(term)) return json([lookup, { ...lookup, foreignAlbumId: 'bad' }]);
      if (/singles/i.test(term))
        return json([
          // Lidarr gives the archive's cover over plain http, or none at all (often for singles).
          { ...lookup, foreignAlbumId: SINGLE_HTTP, title: 'Plain Http', albumType: 'Single', images: [{ coverType: 'cover', remoteUrl: 'http://coverartarchive.org/release/y/front.jpg' }] },
          { ...lookup, foreignAlbumId: SINGLE_BARE, title: 'No Picture', albumType: 'Single', images: [] },
          { ...lookup, foreignAlbumId: IN_LIDARR, title: 'Already Wanted', albumType: 'Single', images: [] },
        ]);
      if (term === `lidarr:${FRESH}`) return json(lidarrKnowsFresh ? [{ ...lookup, foreignAlbumId: FRESH, title: 'Brand New Single', albumType: 'Single', artist: { foreignArtistId: FRESH_ARTIST, artistName: 'Static Bloom' } }] : []);
      if (term === `lidarr:${NEON}` || /neon/i.test(term)) return json([{ ...lookup, foreignAlbumId: NEON, title: 'Neon Tides', artist: { foreignArtistId: LUNAR, artistName: 'Lunar Avenue' } }]);
      return json([]);
    }
    if (p === 'album' && method === 'GET') return json(lidarrAlbums);
    if (p === 'album' && method === 'POST') {
      const sent = JSON.parse(String(init!.body)) as { foreignAlbumId: string };
      lidarrAlbums.push({ id: 77, foreignAlbumId: sent.foreignAlbumId, monitored: true, statistics: { trackFileCount: 0, trackCount: 10 } });
      return json({ id: 77 }, 201);
    }
    if (p === 'artist') return json([]);
    if (p === 'queue') return json({ records: queue });
    if (p === 'album/monitor' || p === 'command') return json({}, 202);
    return new Response(null, { status: 404 });
  }
  if (url.host === 'mb.local') {
    if (url.pathname === `/ws/2/release-group/${NEON}`) return json({ id: NEON, title: 'Neon Tides', 'first-release-date': '2024-02-02', genres: [{ name: 'synthwave', count: 3 }], 'artist-credit': [{ artist: { id: LUNAR, name: 'Lunar Avenue' } }] });
    if (url.pathname === `/ws/2/release-group/${GLASS}`) return json({ id: GLASS, title: 'Glass', 'first-release-date': '2019', genres: [{ name: 'art pop', count: 2 }], 'artist-credit': [{ artist: { id: MIRA, name: 'Mira K' } }] });
    const freshGroup = { id: FRESH, title: 'Brand New Single', 'primary-type': 'Single', 'first-release-date': '2026-12-12', 'artist-credit': [{ artist: { id: FRESH_ARTIST, name: 'Static Bloom' } }] };
    if (url.pathname === `/ws/2/release-group/${FRESH}`) return json(freshGroup);
    if (url.pathname === '/ws/2/release-group') {
      const q = url.searchParams.get('query') ?? '';
      if (/static/i.test(q) && q.includes('artist:(')) return json({ 'release-groups': [{ id: WANTED, title: 'Midnight Static', 'artist-credit': [{ artist: { id: WANTED_ARTIST, name: 'Static Bloom' } }] }, freshGroup, { id: 'not-an-id', title: 'Broken' }] });
      if (q.includes('"Glass"')) return json({ 'release-groups': [{ id: GLASS, title: 'Glass', score: 100 }] });
      return json({ 'release-groups': [{ id: '99999999-9999-4999-8999-999999999999', title: 'Something else', score: 60 }] });
    }
    return new Response(null, { status: 404 });
  }
  if (url.host === 'coverartarchive.org') {
    if (url.pathname === '/release/x/front.jpg') return new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    if (url.pathname === `/release-group/${GLASS}/front-500`) return new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    // The archive sends you on to archive.org; a broken or hostile hop may send you anywhere.
    if (url.pathname === '/release/hop/front.jpg') return new Response(null, { status: 307, headers: { location: 'https://ia800.us.archive.org/x/front.jpg' } });
    if (url.pathname === '/release/away/front.jpg') return new Response(null, { status: 302, headers: { location: 'http://lidarr.local:8686/api/v1/system/status' } });
    if (url.pathname === '/release/big/front.jpg') return new Response(new Uint8Array(4 * 1024 * 1024), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    return new Response(null, { status: 404 });
  }
  if (url.host === 'ia800.us.archive.org') return new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  return new Response(null, { status: 404 });
};

function tone(file: string, tags: Record<string, string>) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', ...meta, file]);
}

const call = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object, cookie = admin) => env.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
const album = (title: string) => env.ctx.db.select().from(musicAlbums).where(eq(musicAlbums.title, title)).get()!;

beforeAll(async () => {
  env = await createTestEnv({ fetchImpl: fakeFetch });
  admin = await setupAdmin(env.app);
  const root = path.join(env.mediaDir, 'music');
  // Tagged by Lidarr/Picard (with its MusicBrainz id), without a year or genre.
  tone(path.join(root, 'Lunar Avenue', 'Neon Tides', '01 - Afterglow.flac'), { artist: 'Lunar Avenue', album: 'Neon Tides', title: 'Afterglow', MUSICBRAINZ_RELEASEGROUPID: NEON });
  // No id, no cover: found by a search, cover from the Cover Art Archive.
  tone(path.join(root, 'Mira K', 'Glass', '01 - Glass.flac'), { artist: 'Mira K', album: 'Glass', title: 'Glass' });
  // MusicBrainz does not know it.
  tone(path.join(root, 'Nobody', 'Basement Tapes', '01 - Hum.flac'), { artist: 'Nobody', album: 'Basement Tapes', title: 'Hum', date: '2001' });
  await addLibrary(env, admin, 'music', 'music');
}, 60_000);
afterAll(async () => {
  await env.cleanup();
});

describe('MusicBrainz', () => {
  it('keeps the MusicBrainz id from the tags when scanning', () => {
    expect(album('Neon Tides').mbid).toBe(NEON);
    expect(album('Glass').mbid).toBeNull();
  });

  it('is off until an administrator sets it up, with a contact address', async () => {
    expect((await call('GET', '/api/admin/musicbrainz')).json()).toMatchObject({ enabled: false, url: 'https://musicbrainz.org', status: { albums: 3, matched: 1 } });
    const { cookie } = await createUser(env.app, admin, 'viewer');
    expect((await call('GET', '/api/admin/musicbrainz', undefined, cookie)).statusCode).toBe(403);
    expect((await call('PUT', '/api/admin/musicbrainz', { enabled: true, contact: '' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/admin/musicbrainz', { enabled: true, contact: 'not an address' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/admin/musicbrainz', { enabled: true, contact: 'me@example.com', extra: 1 })).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/musicbrainz/run')).statusCode).toBe(409);
  });

  it('fills in years, genres, ids and a missing cover, asking with the contact address', async () => {
    calls = [];
    const res = await call('PUT', '/api/admin/musicbrainz', { enabled: true, contact: 'me@example.com', url: 'https://mb.local' });
    expect(res.statusCode).toBe(200);
    await env.ctx.musicbrainz.run();
    const neon = album('Neon Tides');
    expect(neon).toMatchObject({ year: 2024, genre: 'Synthwave', mbid: NEON });
    expect(neon.fetchedCover).toBeNull(); // no cover found there
    const glass = album('Glass');
    expect(glass).toMatchObject({ year: 2019, genre: 'Art pop', mbid: GLASS });
    expect(glass.fetchedCover).toBeTruthy();
    const basement = album('Basement Tapes');
    expect(basement).toMatchObject({ mbid: null, year: 2001 });
    expect(basement.metadataCheckedAt).toBeTruthy();
    // The cover is served like any other, and listed.
    const listed = (await call('GET', '/api/music/albums')).json().items.find((a: { title: string }) => a.title === 'Glass');
    expect(listed.cover).toBe(`/api/music/albums/${glass.id}/cover`);
    const cover = await call('GET', `/api/music/albums/${glass.id}/cover`);
    expect(cover.statusCode).toBe(200);
    expect(cover.rawPayload).toEqual(JPEG);
    // Only MusicBrainz and the Cover Art Archive were asked, with Vidalune's name and the contact.
    const hosts = new Set(calls.map((c) => new URL(c.url).host));
    expect([...hosts].sort()).toEqual(['coverartarchive.org', 'mb.local']);
    expect(calls.every((c) => c.agent?.startsWith('Vidalune/') && c.agent.includes('me@example.com'))).toBe(true);
    // A second round asks nothing again.
    calls = [];
    await env.ctx.musicbrainz.run();
    expect(calls).toEqual([]);
    expect((await call('GET', '/api/admin/musicbrainz')).json().status).toMatchObject({ albums: 3, matched: 2, waiting: 0, covers: 1 });
  });
});

describe('Lidarr and music requests', () => {
  it('has no requests until Lidarr is connected with a profile and folder', async () => {
    expect((await call('GET', '/api/music/requests/status')).json()).toEqual({ enabled: false, instant: true });
    expect((await call('GET', '/api/music/requests/search?q=static')).statusCode).toBe(409);
    expect((await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686', apiKey: 'wrong-key-123456' })).statusCode).toBe(502);
    const saved = await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686/', apiKey: KEY });
    expect(saved.json()).toMatchObject({ url: 'http://lidarr.local:8686', hasKey: true, ready: false, version: '2.9.6' });
    expect(JSON.stringify(saved.json())).not.toContain(KEY);
    expect((await call('GET', '/api/admin/lidarr/options')).json()).toEqual({
      qualityProfiles: [{ id: 1, name: 'Lossless' }],
      metadataProfiles: [{ id: 2, name: 'Standard' }],
      rootFolders: [{ path: '/music', freeSpace: 1e12 }],
    });
    expect((await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686', qualityProfileId: 9, metadataProfileId: 2, rootFolder: '/music' })).statusCode).toBe(400);
    const ready = await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686', qualityProfileId: 1, metadataProfileId: 2, rootFolder: '/music' });
    expect(ready.json()).toMatchObject({ ready: true, qualityProfileId: 1, metadataProfileId: 2, rootFolder: '/music' });
    expect((await call('GET', '/api/music/requests/status')).json()).toEqual({ enabled: true, instant: true });
  });

  it('searches albums through Lidarr, saying what is here already', async () => {
    const res = (await call('GET', '/api/music/requests/search?q=static')).json();
    expect(res.results[0]).toEqual({ mbid: WANTED, artistMbid: WANTED_ARTIST, title: 'Midnight Static', artist: 'Static Bloom', year: 2021, type: 'Album', cover: COVER, here: false, requested: null, lidarr: null });
    // The cover comes through this server, and only from a picture host.
    const cover = await call('GET', COVER);
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/jpeg');
    expect(cover.rawPayload).toEqual(JPEG);
    expect((await call('GET', `/api/music/requests/cover?url=${encodeURIComponent('http://lidarr.local:8686/api/v1/system/status')}`)).statusCode).toBe(400);
    expect((await call('GET', `/api/music/requests/cover?url=${encodeURIComponent('https://coverartarchive.org.evil.test/x.jpg')}`)).statusCode).toBe(400);
    expect((await call('GET', '/api/music/requests/search?q=neon')).json().results[0]).toMatchObject({ mbid: NEON, here: true });
    expect((await call('GET', '/api/music/requests/search?q=a')).statusCode).toBe(400);
    expect((await call('POST', '/api/music/requests', { mbid: NEON })).statusCode).toBe(409);
    expect((await call('POST', '/api/music/requests', { mbid: 'nope' })).statusCode).toBe(400);
  });

  it('follows cover redirects only to picture hosts, and never reads a cover past the limit', async () => {
    const asked: string[] = [];
    const watch: typeof fakeFetch = (input, init) => {
      asked.push(String(input));
      expect(init?.redirect).toBe('manual');
      return fakeFetch(input, init);
    };
    const get = (raw: string) => fetchCover(watch, raw);
    expect((await get('https://coverartarchive.org/release/hop/front.jpg'))?.bytes).toEqual(JPEG);
    expect(asked).toEqual(['https://coverartarchive.org/release/hop/front.jpg', 'https://ia800.us.archive.org/x/front.jpg']);
    asked.length = 0;
    // A redirect off the picture hosts is not followed: the server never asks Lidarr.
    expect(await get('https://coverartarchive.org/release/away/front.jpg')).toBeNull();
    expect(asked).toEqual(['https://coverartarchive.org/release/away/front.jpg']);
    expect(await get('https://coverartarchive.org/release/big/front.jpg')).toBeNull();
    const route = (raw: string) => call('GET', `/api/music/requests/cover?url=${encodeURIComponent(raw)}`);
    expect((await route('https://coverartarchive.org/release/hop/front.jpg')).statusCode).toBe(200);
    expect((await route('https://coverartarchive.org/release/away/front.jpg')).statusCode).toBe(502);
    expect((await route('https://coverartarchive.org/release/big/front.jpg')).statusCode).toBe(502);
  });

  it('gives every result a cover over https and says what Lidarr has already', async () => {
    lidarrAlbums.push({ id: 90, foreignAlbumId: IN_LIDARR, monitored: true, statistics: { trackFileCount: 0, trackCount: 1 } });
    env.ctx.lidarr.forget();
    const res = (await call('GET', '/api/music/requests/search?q=singles')).json();
    const cover = (raw: string) => `/api/music/requests/cover?url=${encodeURIComponent(raw)}`;
    expect(res.results).toMatchObject([
      { title: 'Plain Http', cover: cover('https://coverartarchive.org/release/y/front.jpg'), lidarr: null },
      { title: 'No Picture', cover: cover(`https://coverartarchive.org/release-group/${SINGLE_BARE}/front-250`), lidarr: null },
      { title: 'Already Wanted', lidarr: 'wanted', requested: null },
    ]);
    lidarrAlbums.pop();
    env.ctx.lidarr.forget();
  });

  it('also finds on MusicBrainz what Lidarr does not show yet, and sends it once Lidarr knows it', async () => {
    env.ctx.db.delete(musicRequests).run();
    const res = (await call('GET', '/api/music/requests/search?q=static')).json();
    // Lidarr's album first, MusicBrainz's extra after it; the same album only once.
    expect(res.results.map((r: { mbid: string }) => r.mbid)).toEqual([WANTED, FRESH]);
    expect(res.results[1]).toMatchObject({
      title: 'Brand New Single',
      artist: 'Static Bloom',
      year: 2026,
      type: 'Single',
      cover: `/api/music/requests/cover?url=${encodeURIComponent(`https://coverartarchive.org/release-group/${FRESH}/front-250`)}`,
      requested: null,
    });
    // The same search again is answered from memory: MusicBrainz is asked once.
    calls = [];
    await call('GET', '/api/music/requests/search?q=Static');
    expect(calls.filter((c) => new URL(c.url).host === 'mb.local')).toEqual([]);
    // Asked for while Lidarr does not know it yet: kept, with the reason, and sent again later.
    const made = (await call('POST', '/api/music/requests', { mbid: FRESH })).json();
    // Shown as waiting (not failed): Vidalune sends it again by itself.
    expect(made).toMatchObject({ title: 'Brand New Single', artist: 'Static Bloom', state: 'waiting' });
    const row = env.ctx.db.select().from(musicRequests).where(eq(musicRequests.mbid, FRESH)).get()!;
    expect(row).toMatchObject({ state: 'failed', error: LIDARR_UNKNOWN });
    env.ctx.lidarr.forget();
    const again = (await call('GET', '/api/music/requests/search?q=static')).json().results.find((r: { mbid: string }) => r.mbid === FRESH);
    expect(again.requested).toBe('waiting');
    await env.ctx.musicRequests.sweep();
    expect(env.ctx.db.select().from(musicRequests).where(eq(musicRequests.id, row.id)).get()!.state).toBe('failed'); // not again so soon
    lidarrKnowsFresh = true;
    env.ctx.db.update(musicRequests).set({ updatedAt: Date.now() - 7 * 3_600_000 }).where(eq(musicRequests.id, row.id)).run();
    await env.ctx.musicRequests.sweep();
    expect(env.ctx.db.select().from(musicRequests).where(eq(musicRequests.id, row.id)).get()).toMatchObject({ state: 'approved', error: null });
    expect(lidarrAlbums.some((a) => a.foreignAlbumId === FRESH)).toBe(true);
    lidarrAlbums = lidarrAlbums.filter((a) => a.foreignAlbumId !== FRESH);
    env.ctx.lidarr.forget();
    env.ctx.db.delete(musicRequests).run();
  });

  it('searches MusicBrainz alone when Lidarr is down', async () => {
    const saved = env.ctx.settings.get().lidarr;
    env.ctx.settings.update({ lidarr: { ...saved, url: 'http://down.local:8686' } });
    const res = await call('GET', '/api/music/requests/search?q=static');
    expect(res.statusCode).toBe(200);
    expect(res.json().results.map((r: { mbid: string }) => r.mbid)).toEqual([WANTED, FRESH]);
    env.ctx.settings.update({ lidarr: saved });
  });

  it("waits for an administrator for a viewer's request, then sends it to Lidarr and shows how far it is", async () => {
    const viewer = await createUser(env.app, admin, 'listener');
    calls = [];
    const made = await call('POST', '/api/music/requests', { mbid: WANTED }, viewer.cookie);
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ title: 'Midnight Static', artist: 'Static Bloom', state: 'pending' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect((await call('POST', '/api/music/requests', { mbid: WANTED }, viewer.cookie)).statusCode).toBe(409);
    // A viewer cannot approve, and sees only their own.
    const id = made.json().id;
    expect((await call('POST', `/api/admin/music/requests/${id}/approve`, undefined, viewer.cookie)).statusCode).toBe(403);
    const other = await createUser(env.app, admin, 'other');
    expect((await call('GET', '/api/music/requests', undefined, other.cookie)).json().items).toEqual([]);
    expect((await call('DELETE', `/api/music/requests/${id}`, undefined, other.cookie)).statusCode).toBe(404);

    const approved = await call('POST', `/api/admin/music/requests/${id}/approve`);
    expect(approved.json()).toMatchObject({ state: 'approved', user: 'listener', error: null });
    const added = calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/v1/album'))!;
    expect(added.body).toMatchObject({
      foreignAlbumId: WANTED,
      monitored: true,
      addOptions: { searchForNewAlbum: true },
      artist: { foreignArtistId: WANTED_ARTIST, qualityProfileId: 1, metadataProfileId: 2, rootFolderPath: '/music', addOptions: { monitor: 'none' } },
    });
    // Approved: a viewer cannot cancel it any more.
    expect((await call('DELETE', `/api/music/requests/${id}`, undefined, viewer.cookie)).statusCode).toBe(409);

    env.ctx.lidarr.forget();
    queue = [{ albumId: 77, size: 1000, sizeleft: 250, status: 'downloading' }];
    const mine = (await call('GET', '/api/music/requests', undefined, viewer.cookie)).json().items;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ state: 'approved', download: { fraction: 0.75, status: 'downloading' } });
    expect(mine[0].user).toBeUndefined();

    // Lidarr has all the tracks: available.
    env.ctx.lidarr.forget();
    queue = [];
    lidarrAlbums[0] = { ...lidarrAlbums[0], statistics: { trackFileCount: 10, trackCount: 10, percentOfTracks: 100 } };
    await env.ctx.musicRequests.sweep();
    expect((await call('GET', '/api/music/requests', undefined, viewer.cookie)).json().items[0]).toMatchObject({ state: 'available', download: null });
  });

  it('lets an administrator decline with a reason, and a viewer cancel a waiting one', async () => {
    const viewer = await createUser(env.app, admin, 'asker');
    lidarrAlbums = [];
    env.ctx.db.delete(musicRequests).run();
    const a = (await call('POST', '/api/music/requests', { mbid: WANTED }, viewer.cookie)).json();
    const declined = await call('POST', `/api/admin/music/requests/${a.id}/decline`, { reason: 'Not on this server' });
    expect(declined.json()).toMatchObject({ state: 'declined', declineReason: 'Not on this server' });
    expect((await call('POST', `/api/admin/music/requests/${a.id}/approve`)).statusCode).toBe(409);
    // Declined: it can be asked for again, and the new one cancelled while it waits.
    const b = (await call('POST', '/api/music/requests', { mbid: WANTED }, viewer.cookie)).json();
    expect(b.state).toBe('pending');
    expect((await call('DELETE', `/api/music/requests/${b.id}`, undefined, viewer.cookie)).statusCode).toBe(200);
  });

  it('turns requests off for a kids profile and an account without requests', async () => {
    const viewer = await createUser(env.app, admin, 'noaccess');
    await env.app.inject({ method: 'PUT', url: `/api/users/${viewer.id}`, headers: { cookie: admin }, payload: { seerrAccess: false } });
    expect((await call('GET', '/api/music/requests/status', undefined, viewer.cookie)).json().enabled).toBe(false);
    expect((await call('GET', '/api/music/requests/search?q=static', undefined, viewer.cookie)).statusCode).toBe(403);
    expect((await call('POST', '/api/music/requests', { mbid: WANTED }, viewer.cookie)).statusCode).toBe(403);
  });

  it('forgets profiles and folder when another Lidarr is set, and turns off', async () => {
    const off = await call('PUT', '/api/admin/lidarr', { url: '' });
    expect(off.json()).toMatchObject({ url: '', hasKey: false, ready: false });
    expect((await call('GET', '/api/music/requests/status')).json().enabled).toBe(false);
  });
});
