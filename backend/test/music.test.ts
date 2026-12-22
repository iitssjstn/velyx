import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addLibrary, createTestEnv, createUser, rescan, setupAdmin, type TestEnv } from './helpers.js';
import { coverAmong, fromFileName, musicSortName, tagsOf } from '../src/services/music-tags.js';

describe('music tags (pure)', () => {
  it('reads a number and title from the file name', () => {
    expect(fromFileName('/m/03 - Afterglow.flac')).toEqual({ number: 3, title: 'Afterglow' });
    expect(fromFileName('/m/1-07 Night Drive.mp3')).toEqual({ number: 7, title: 'Night Drive' });
    expect(fromFileName('/m/Just a title.mp3')).toEqual({ number: null, title: 'Just a title' });
  });

  it('falls back on the folders, and reads tags without case', () => {
    const root = '/music';
    const file = '/music/Lunar Avenue/2024 - Neon Tides/02 - Night Drive.flac';
    expect(tagsOf({ format: {} }, file, root)).toMatchObject({ artist: 'Lunar Avenue', albumArtist: 'Lunar Avenue', album: 'Neon Tides', title: 'Night Drive', number: 2, year: 2024 });
    const tagged = tagsOf({ format: { tags: { ARTIST: 'X feat. Y', ALBUM_ARTIST: 'X', Album: 'Real', TRACK: '4/12', DISC: '2/2', DATE: '2019-05-01', GENRE: 'Pop;Dance' } } }, file, root);
    expect(tagged).toMatchObject({ artist: 'X feat. Y', albumArtist: 'X', album: 'Real', number: 4, disc: 2, year: 2019, genre: 'Pop' });
  });

  it('finds a cover picture and sorts without "The"', () => {
    expect(coverAmong(['01.flac', 'Folder.JPG', 'back.jpg'])).toBe('Folder.JPG');
    expect(coverAmong(['01.flac'])).toBeNull();
    expect(musicSortName('The Beatles')).toBe('beatles');
  });
});

let env: TestEnv;
let admin: string;
let libraryId: number;

function ffmpeg(args: string[]) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
}
function tone(file: string, tags: Record<string, string>, opts: { seconds?: number; picture?: string } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  const input = ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${opts.seconds ?? 2}`];
  if (opts.picture) ffmpeg([...input, '-i', opts.picture, '-map', '0:a', '-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-id3v2_version', '3', ...meta, file]);
  else ffmpeg([...input, ...meta, file]);
}

beforeAll(async () => {
  env = await createTestEnv();
  admin = await setupAdmin(env.app);
  const root = path.join(env.mediaDir, 'music');
  const picture = path.join(env.mediaDir, 'pic.jpg');
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=purple:s=64x64', '-frames:v', '1', picture]);
  const neon = path.join(root, 'Lunar Avenue', 'Neon Tides (2024)');
  tone(path.join(neon, '02 - Night Drive.flac'), { artist: 'Lunar Avenue', album: 'Neon Tides', title: 'Night Drive', track: '2', date: '2024', genre: 'Synthwave' });
  tone(path.join(neon, '01 - Afterglow.flac'), { artist: 'Lunar Avenue', album: 'Neon Tides', title: 'Afterglow', track: '1', date: '2024', genre: 'Synthwave' });
  fs.copyFileSync(picture, path.join(neon, 'cover.jpg'));
  tone(path.join(root, 'Mira K', 'Glass', 'Glass.mp3'), { artist: 'Mira K', album: 'Glass', title: 'Glass', track: '1' }, { picture });
  tone(path.join(root, 'Mix', 'Summer Mix', '01.mp3'), { artist: 'Band One', album: 'Summer Mix', title: 'Sun', track: '1', compilation: '1' });
  tone(path.join(root, 'Mix', 'Summer Mix', '02.mp3'), { artist: 'Mira K', album: 'Summer Mix', title: 'Shade', track: '2', compilation: '1' });
  tone(path.join(root, 'Untagged Artist', 'Folder Album', '03 - Folder Song.wav'), {});
  fs.writeFileSync(path.join(root, 'Mix', 'empty.mp3'), '');
  libraryId = (await addLibrary(env, admin, 'music', 'music')).id;
}, 60_000);
afterAll(async () => {
  await env.cleanup();
});

const get = (url: string, cookie = admin, headers: Record<string, string> = {}) => env.app.inject({ url, headers: { cookie, ...headers } });
async function albumByTitle(title: string, cookie = admin) {
  const items = (await get('/api/music/albums', cookie)).json().items as Array<{ id: number; title: string }>;
  return items.find((a) => a.title === title)!;
}

describe('music library', () => {
  it('scans albums, artists and tracks from tags and folders', async () => {
    const overview = (await get('/api/music')).json();
    expect(overview).toMatchObject({ enabled: true, albums: 4, tracks: 6 });
    const albums = (await get('/api/music/albums')).json();
    expect(albums.items.map((a: { title: string; artist: string }) => `${a.artist} · ${a.title}`)).toEqual([
      'Untagged Artist · Folder Album',
      'Mira K · Glass',
      'Lunar Avenue · Neon Tides',
      'Various Artists · Summer Mix',
    ]);
    const libs = (await get('/api/libraries')).json().libraries as Array<{ id: number; type: string; itemCount: number; fileCount: number }>;
    expect(libs.find((l) => l.id === libraryId)).toMatchObject({ type: 'music', itemCount: 4, fileCount: 6 });
  });

  it('opens an album with its tracks in order', async () => {
    const neon = await albumByTitle('Neon Tides');
    const album = (await get(`/api/music/albums/${neon.id}`)).json();
    expect(album).toMatchObject({ title: 'Neon Tides', artist: 'Lunar Avenue', year: 2024, genre: 'Synthwave', discs: 1 });
    expect(album.tracks.map((t: { number: number; title: string; lossless: boolean }) => [t.number, t.title, t.lossless])).toEqual([
      [1, 'Afterglow', true],
      [2, 'Night Drive', true],
    ]);
    expect(album.durationSec).toBeGreaterThan(3.5);
  });

  it('serves the cover next to the tracks and the one inside a track', async () => {
    const neon = await albumByTitle('Neon Tides');
    const file = await get(`/api/music/albums/${neon.id}/cover`);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    const glass = await albumByTitle('Glass');
    expect((await get('/api/music/albums')).json().items.find((a: { id: number }) => a.id === glass.id).cover).toBe(`/api/music/albums/${glass.id}/cover`);
    const inside = await get(`/api/music/albums/${glass.id}/cover`);
    expect(inside.statusCode).toBe(200);
    expect(inside.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    const none = await albumByTitle('Folder Album');
    expect((await get(`/api/music/albums/${none.id}/cover`)).statusCode).toBe(404);
  });

  it('shows an artist with their albums and where they appear on others', async () => {
    const artists = (await get('/api/music/artists')).json().items as Array<{ id: number; name: string }>;
    expect(artists.map((a) => a.name)).toEqual(['Lunar Avenue', 'Mira K', 'Untagged Artist', 'Various Artists']);
    const mira = (await get(`/api/music/artists/${artists[1]!.id}`)).json();
    expect(mira.albums.map((a: { title: string }) => a.title)).toEqual(['Glass']);
    expect(mira.appearsOn.map((a: { title: string }) => a.title)).toEqual(['Summer Mix']);
    expect(mira.topTracks.map((t: { title: string }) => t.title).sort()).toEqual(['Glass', 'Shade']);
  });

  it('searches tracks by title, artist or album', async () => {
    expect((await get('/api/music/tracks?q=shade')).json().items.map((t: { title: string }) => t.title)).toEqual(['Shade']);
    expect((await get('/api/music/tracks?q=neon')).json().total).toBe(2);
    expect((await get('/api/music/tracks?q=100%25')).json().total).toBe(0);
    expect((await get('/api/music/albums?sort=nonsense')).statusCode).toBe(400);
  });
});

describe('playing music', () => {
  it('plays a lossless file as it is, with seeking', async () => {
    const neon = await albumByTitle('Neon Tides');
    const track = (await get(`/api/music/albums/${neon.id}`)).json().tracks[0];
    const info = (await get(`/api/music/tracks/${track.id}/playback`)).json();
    expect(info).toMatchObject({ direct: true, streamUrl: `/api/music/tracks/${track.id}/stream` });
    const part = await get(info.streamUrl, admin, { range: 'bytes=0-99' });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-type']).toBe('audio/flac');
    expect(part.rawPayload.length).toBe(100);
  });

  it('converts a file a browser cannot play to AAC while it plays', async () => {
    const album = await albumByTitle('Folder Album');
    const track = (await get(`/api/music/albums/${album.id}`)).json().tracks[0];
    expect(track).toMatchObject({ title: 'Folder Song', number: 3, artist: 'Untagged Artist' });
    const aac = await get(`/api/music/tracks/${track.id}/stream?format=aac&start=0.5`);
    expect(aac.statusCode).toBe(200);
    expect(aac.headers['content-type']).toBe('audio/aac');
    // ADTS frames start with 0xFFF.
    expect(aac.rawPayload[0]).toBe(0xff);
    expect(aac.rawPayload[1]! & 0xf0).toBe(0xf0);
  });

  it('hands out a token for the direct address that opens that one track only', async () => {
    await env.app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie: admin }, payload: { serverUrl: 'https://music.example.com' } });
    const neon = await albumByTitle('Neon Tides');
    const [first, second] = (await get(`/api/music/albums/${neon.id}`)).json().tracks;
    const info = (await get(`/api/music/tracks/${first.id}/playback`)).json();
    expect(info.directPlayback.endpoints).toEqual([{ type: 'public', url: 'https://music.example.com' }]);
    const token = info.directPlayback.token as string;
    const own = await env.app.inject({ url: `/api/music/tracks/${first.id}/stream?cast=${token}` });
    expect(own.statusCode).toBe(200);
    expect(own.headers['access-control-allow-origin']).toBe('*');
    expect((await env.app.inject({ method: 'HEAD', url: `/api/music/tracks/${first.id}/stream?cast=${token}` })).statusCode).toBe(200);
    expect((await env.app.inject({ url: `/api/music/tracks/${second.id}/stream?cast=${token}` })).statusCode).toBe(401);
    expect((await env.app.inject({ url: `/api/music/albums?cast=${token}` })).statusCode).toBe(401);
    expect((await env.app.inject({ url: `/api/media/1/stream?cast=${token}` })).statusCode).toBe(401);
    // The lock screen of the phone fetches the cover of the track's own album, and no other.
    const cover = await env.app.inject({ url: `/api/music/albums/${neon.id}/cover?cast=${token}` });
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/jpeg');
    const glass = await albumByTitle('Glass');
    expect((await env.app.inject({ url: `/api/music/albums/${glass.id}/cover?cast=${token}` })).statusCode).toBe(401);
  });
});

describe('who sees music', () => {
  it('only viewers with access to the library, never a kids profile', async () => {
    const viewer = await createUser(env.app, admin, 'listener');
    expect((await get('/api/music', viewer.cookie)).json().albums).toBe(4);
    const neon = await albumByTitle('Neon Tides');
    const track = (await get(`/api/music/albums/${neon.id}`)).json().tracks[0];

    await env.app.inject({ method: 'PUT', url: `/api/users/${viewer.id}`, headers: { cookie: admin }, payload: { libraryIds: [] } });
    expect((await get('/api/music', viewer.cookie)).json()).toMatchObject({ enabled: false, albums: 0 });
    expect((await get(`/api/music/albums/${neon.id}`, viewer.cookie)).statusCode).toBe(404);
    expect((await get(`/api/music/tracks/${track.id}/stream`, viewer.cookie)).statusCode).toBe(404);
    expect((await env.app.inject({ method: 'PUT', url: `/api/music/favorites/album/${neon.id}`, headers: { cookie: viewer.cookie } })).statusCode).toBe(404);
    await env.app.inject({ method: 'PUT', url: `/api/users/${viewer.id}`, headers: { cookie: admin }, payload: { libraryIds: null } });

    const kid = (await env.app.inject({ method: 'POST', url: '/api/profiles', headers: { cookie: viewer.cookie }, payload: { name: 'Kid', maxAge: 12 } })).json();
    const selected = await env.app.inject({ method: 'POST', url: '/api/profiles/select', headers: { cookie: viewer.cookie }, payload: { id: kid.id } });
    expect(selected.statusCode).toBe(200);
    expect((await get('/api/music', viewer.cookie)).json().enabled).toBe(false);
    expect((await get(`/api/music/tracks/${track.id}/stream`, viewer.cookie)).statusCode).toBe(404);
  });

  it('keeps favourites and what was played per profile', async () => {
    const viewer = await createUser(env.app, admin, 'fan');
    const glass = await albumByTitle('Glass');
    const track = (await get(`/api/music/albums/${glass.id}`)).json().tracks[0];
    const put = (url: string) => env.app.inject({ method: 'PUT', url, headers: { cookie: viewer.cookie } });
    expect((await put(`/api/music/favorites/album/${glass.id}`)).json()).toEqual({ favorite: true });
    expect((await put(`/api/music/favorites/track/${track.id}`)).statusCode).toBe(200);
    expect((await put(`/api/music/favorites/playlist/1`)).statusCode).toBe(400);
    expect((await get('/api/music/albums?favorites=1', viewer.cookie)).json().items.map((a: { title: string }) => a.title)).toEqual(['Glass']);
    expect((await get('/api/music/tracks?favorites=1', viewer.cookie)).json().items[0]).toMatchObject({ title: 'Glass', favorite: true });
    expect((await get('/api/music/albums?favorites=1')).json().total).toBe(0);

    const play = (body: object) => env.app.inject({ method: 'POST', url: '/api/music/plays', headers: { cookie: viewer.cookie }, payload: body });
    expect((await play({ trackId: track.id })).statusCode).toBe(200);
    expect((await play({ trackId: track.id, extra: 1 })).statusCode).toBe(400);
    expect((await get('/api/music', viewer.cookie)).json().recentlyPlayed.map((a: { title: string }) => a.title)).toEqual(['Glass']);
    expect((await get('/api/music')).json().recentlyPlayed).toEqual([]);

    const del = await env.app.inject({ method: 'DELETE', url: `/api/music/favorites/album/${glass.id}`, headers: { cookie: viewer.cookie } });
    expect(del.json()).toEqual({ favorite: false });
    expect((await get('/api/music/albums?favorites=1', viewer.cookie)).json().total).toBe(0);
  });
});

describe('rescanning music', () => {
  it('drops removed tracks and empty albums, and keeps everything when the folder is empty', async () => {
    const root = path.join(env.mediaDir, 'music');
    fs.rmSync(path.join(root, 'Untagged Artist'), { recursive: true });
    await rescan(env, libraryId);
    expect((await get('/api/music')).json()).toMatchObject({ albums: 3, tracks: 5 });
    expect((await get('/api/music/artists')).json().items.map((a: { name: string }) => a.name)).not.toContain('Untagged Artist');

    const moved = `${root}-away`;
    fs.renameSync(root, moved);
    fs.mkdirSync(root);
    await rescan(env, libraryId);
    expect((await get('/api/music')).json()).toMatchObject({ albums: 3, tracks: 5 });
    fs.rmSync(root, { recursive: true });
    fs.renameSync(moved, root);
  });
});

describe('a music drive that falls away', () => {
  it('keeps the albums of a folder that is there but empty, until that is confirmed', async () => {
    const own = await createTestEnv();
    try {
      const boss = await setupAdmin(own.app);
      const root = path.join(own.mediaDir, 'music');
      for (const [disk, album] of [['disk1', 'One'], ['disk2', 'Two'], ['disk2', 'Three']]) tone(path.join(root, disk!, 'Band', album!, '01.flac'), { artist: 'Band', album: album!, title: album!, track: '1' }, { seconds: 1 });
      const lib = await addLibrary(own, boss, 'music', 'music');
      const albums = async () => ((await own.app.inject({ url: '/api/music/albums', headers: { cookie: boss } })).json().items as Array<{ title: string }>).map((a) => a.title).sort();
      const status = async () => (await own.app.inject({ url: '/api/libraries', headers: { cookie: boss } })).json().libraries[0];
      fs.rmSync(path.join(root, 'disk2'), { recursive: true });
      fs.mkdirSync(path.join(root, 'disk2'));
      await rescan(own, lib.id);
      expect(await albums()).toEqual(['One', 'Three', 'Two']);
      expect(await status()).toMatchObject({ lastScanStatus: 'empty', lastScanKept: { files: 2, folders: [path.join(root, 'disk2')] } });
      await own.app.inject({ method: 'POST', url: `/api/libraries/${lib.id}/scan`, headers: { cookie: boss }, payload: { confirmEmpty: true } });
      await own.ctx.scans.whenIdle();
      expect(await albums()).toEqual(['One']);
      expect(await status()).toMatchObject({ lastScanStatus: 'ok', lastScanKept: null });
    } finally {
      await own.cleanup();
    }
  }, 30_000);
});
