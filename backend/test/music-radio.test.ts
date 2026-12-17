import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { addLibrary, createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { musicAlbums, musicArtists, musicDiscoveries, musicPlays, musicTracks } from '../src/db/schema.js';
import { RADIO_MIN_ARTISTS, RADIO_MIN_PLAYS } from '../src/routes/music.js';
import { genreOverlap, genresOf, radioPick, radioScore, type RadioCandidate, type RadioSeed } from '../src/services/music-radio.js';
import { similarFrom } from '../src/services/listenbrainz.js';
import { pickAlbum } from '../src/services/music-discovery.js';

const LUNAR = '22222222-2222-4222-8222-222222222222';
const MIRA = '44444444-4444-4444-8444-444444444444';
const NEW_ARTIST = '88888888-8888-4888-8888-888888888881';
const OTHER_NEW = '88888888-8888-4888-8888-888888888882';
const IN_LIDARR = '88888888-8888-4888-8888-888888888883';
const NEW_ALBUM = '99999999-9999-4999-8999-999999999991';
const OLD_ALBUM = '99999999-9999-4999-8999-999999999992';
const OTHER_ALBUM = '99999999-9999-4999-8999-999999999993';
const RETRO = '55555555-5555-4555-8555-555555555555';
const GHOST = '88888888-8888-4888-8888-888888888884';
const GHOST_ALBUM = '99999999-9999-4999-8999-999999999994';
const KEY = 'lidarr-api-key-1234567890';

describe('radio helpers (pure)', () => {
  it('reads genres from tags however they are written', () => {
    expect(genresOf('Synthwave; Dream-Pop / Electronic')).toEqual(['synthwave', 'dream pop', 'electronic']);
    expect(genresOf(null)).toEqual([]);
    expect(genreOverlap(['synthwave'], ['synthwave'])).toBe(1);
    expect(genreOverlap(['dream pop'], ['synth pop'])).toBe(0.5);
    expect(genreOverlap(['rock'], ['jazz'])).toBe(0);
  });

  const base = (over: Partial<RadioCandidate>): RadioCandidate => ({ id: 1, artistId: 1, albumId: 1, genre: null, year: null, favorite: false, plays: 0, playedAt: null, ...over });
  const seed: RadioSeed = { artistIds: [1], genres: ['synthwave'], year: 2020, similar: new Map([[2, 1]]) };

  it('scores what fits higher: genre, similar artists, era', () => {
    const fits = radioScore(base({ artistId: 3, genre: 'Synthwave', year: 2021 }), seed);
    const alike = radioScore(base({ artistId: 2, genre: 'Jazz', year: 1960 }), seed);
    const nothing = radioScore(base({ artistId: 3, genre: 'Jazz', year: 1960 }), seed);
    expect(fits).toBeGreaterThan(nothing);
    expect(alike).toBeGreaterThan(nothing);
  });

  it('picks no excluded track, at most two per artist and not the same album twice in a row', () => {
    const list: RadioCandidate[] = [];
    let id = 1;
    for (let artist = 1; artist <= 6; artist++) for (let album = 0; album < 2; album++) for (let n = 0; n < 3; n++) list.push(base({ id: id++, artistId: artist, albumId: artist * 10 + album, genre: 'Synthwave' }));
    const picked = radioPick(list, seed, { count: 10, exclude: [1, 2, 3] });
    expect(picked).toHaveLength(10);
    expect(picked.some((p) => [1, 2, 3].includes(p))).toBe(false);
    const byId = new Map(list.map((c) => [c.id, c]));
    const perArtist = new Map<number, number>();
    for (const p of picked) perArtist.set(byId.get(p)!.artistId, (perArtist.get(byId.get(p)!.artistId) ?? 0) + 1);
    expect(Math.max(...perArtist.values())).toBeLessThanOrEqual(2);
    for (let i = 1; i < picked.length; i++) expect(byId.get(picked[i])!.albumId).not.toBe(byId.get(picked[i - 1])!.albumId);
  });

  it('keeps going in a library with one album (the rules give way)', () => {
    const list = [1, 2, 3, 4, 5].map((id) => base({ id }));
    expect(radioPick(list, seed, { count: 5 })).toHaveLength(5);
  });

  it('reads ListenBrainz answers and picks the newest studio album', () => {
    const rows = similarFrom([{ artist_mbid: MIRA, name: 'Mira K', score: 50 }, { artist_mbid: LUNAR, name: 'Self', score: 99 }, { artist_mbid: 'bad', name: 'X', score: 1 }, { data: [{ artist_mbid: NEW_ARTIST, name: 'New', score: 80 }] }], LUNAR);
    expect(rows).toEqual([
      { mbid: NEW_ARTIST, name: 'New', score: 80 },
      { mbid: MIRA, name: 'Mira K', score: 50 },
    ]);
    const a = (mbid: string, year: number, type: string, artist = NEW_ARTIST) => ({ mbid, artistMbid: artist, title: mbid, artist: 'x', year, type, cover: null });
    expect(pickAlbum([a(OLD_ALBUM, 2010, 'Album'), a(NEW_ALBUM, 2022, 'Album'), a(OTHER_ALBUM, 2024, 'Single')], NEW_ARTIST)?.mbid).toBe(NEW_ALBUM);
    expect(pickAlbum([a(OTHER_ALBUM, 2024, 'Single')], NEW_ARTIST)?.mbid).toBe(OTHER_ALBUM);
    expect(pickAlbum([a(OLD_ALBUM, 2010, 'Album', MIRA)], NEW_ARTIST)).toBeNull();
  });
});

let env: TestEnv;
let admin: string;
let calls: string[] = [];
let added: string[] = [];
let listenbrainzDown = false;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const album = (mbid: string, artistMbid: string, artistName: string, title: string, year: number) => ({
  foreignAlbumId: mbid,
  title,
  releaseDate: `${year}-01-01T00:00:00Z`,
  albumType: 'Album',
  images: [{ coverType: 'cover', remoteUrl: 'https://coverartarchive.org/release/x/front.jpg' }],
  artist: { foreignArtistId: artistMbid, artistName },
});

const fakeFetch = async (input: string, init?: RequestInit) => {
  const url = new URL(input);
  const method = init?.method ?? 'GET';
  calls.push(`${method} ${url.host}${url.pathname}`);
  if (url.host === 'labs.api.listenbrainz.org') {
    if (listenbrainzDown) return new Response(null, { status: 503 });
    const id = url.searchParams.get('artist_mbids');
    if (id === LUNAR)
      return json([
        { artist_mbid: MIRA, name: 'Mira K', score: 100 },
        { artist_mbid: NEW_ARTIST, name: 'Static Bloom', score: 90 },
        { artist_mbid: IN_LIDARR, name: 'Already There', score: 85 },
      ]);
    if (id === MIRA) return json([{ artist_mbid: OTHER_NEW, name: 'Glass Echo', score: 70 }]);
    if (id === RETRO) return json([{ artist_mbid: GHOST, name: 'Neon Ghost', score: 60 }]);
    return json([{ artist_mbid: LUNAR, name: 'Lunar Avenue', score: 10 }]);
  }
  if (url.host === 'lidarr.local:8686') {
    const p = url.pathname.replace('/api/v1/', '');
    if (p === 'system/status') return json({ version: '2.9.6' });
    if (p === 'qualityprofile') return json([{ id: 1, name: 'Lossless' }]);
    if (p === 'metadataprofile') return json([{ id: 2, name: 'Standard' }]);
    if (p === 'rootfolder') return json([{ path: '/music', freeSpace: 1e12 }]);
    if (p === 'artist') return json([{ id: 5, foreignArtistId: IN_LIDARR }]);
    if (p === 'artist/lookup') {
      const term = url.searchParams.get('term') ?? '';
      return json(term === 'Retro' ? [{ foreignArtistId: 'retro-imposter', artistName: 'Retro Kids' }, { foreignArtistId: RETRO, artistName: 'Retro' }] : []);
    }
    if (p === 'album/lookup') {
      const term = url.searchParams.get('term') ?? '';
      if (/static bloom/i.test(term)) return json([album(OLD_ALBUM, NEW_ARTIST, 'Static Bloom', 'First', 2010), album(NEW_ALBUM, NEW_ARTIST, 'Static Bloom', 'Midnight Static', 2022)]);
      if (term === `lidarr:${NEW_ALBUM}`) return json([album(NEW_ALBUM, NEW_ARTIST, 'Static Bloom', 'Midnight Static', 2022)]);
      if (/neon ghost/i.test(term)) return json([album(GHOST_ALBUM, GHOST, 'Neon Ghost', 'Haunt', 2021)]);
      if (/glass echo/i.test(term)) return json([album(OTHER_ALBUM, OTHER_NEW, 'Glass Echo', 'Mirrors', 2019)]);
      if (term === `lidarr:${OTHER_ALBUM}`) return json([album(OTHER_ALBUM, OTHER_NEW, 'Glass Echo', 'Mirrors', 2019)]);
      return json([]);
    }
    if (p === 'album' && method === 'GET') return json([]);
    if (p === 'album' && method === 'POST') {
      added.push(String((JSON.parse(String(init!.body)) as { foreignAlbumId: string }).foreignAlbumId));
      return json({ id: 77 }, 201);
    }
    if (p === 'queue') return json({ records: [] });
    return json({}, 202);
  }
  return new Response(null, { status: 404 });
};

function tone(file: string, tags: Record<string, string>) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', ...meta, file]);
}

const call = (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object, cookie = admin) => env.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
const trackId = async (title: string) => ((await call('GET', `/api/music/tracks?q=${encodeURIComponent(title)}`)).json().items as Array<{ id: number; title: string }>).find((t) => t.title === title)!.id;

beforeAll(async () => {
  env = await createTestEnv({ fetchImpl: fakeFetch });
  admin = await setupAdmin(env.app);
  const root = path.join(env.mediaDir, 'music');
  const lunar = { artist: 'Lunar Avenue', MUSICBRAINZ_ARTISTID: LUNAR, MUSICBRAINZ_ALBUMARTISTID: LUNAR, genre: 'Synthwave', date: '2024' };
  tone(path.join(root, 'Lunar Avenue', 'Neon Tides', '01 - Afterglow.flac'), { ...lunar, album: 'Neon Tides', title: 'Afterglow', track: '1' });
  tone(path.join(root, 'Lunar Avenue', 'Neon Tides', '02 - Night Drive.flac'), { ...lunar, album: 'Neon Tides', title: 'Night Drive', track: '2' });
  tone(path.join(root, 'Lunar Avenue', 'Tidal', '01 - Undertow.flac'), { ...lunar, album: 'Tidal', title: 'Undertow', track: '1' });
  const mira = { artist: 'Mira K', MUSICBRAINZ_ARTISTID: MIRA, MUSICBRAINZ_ALBUMARTISTID: MIRA, genre: 'Jazz', date: '1975' };
  tone(path.join(root, 'Mira K', 'Glass', '01 - Glass.flac'), { ...mira, album: 'Glass', title: 'Glass', track: '1' });
  tone(path.join(root, 'Mira K', 'Glass', '02 - Shade.flac'), { ...mira, album: 'Glass', title: 'Shade', track: '2' });
  tone(path.join(root, 'Retro', 'Wave', '01 - Pulse.flac'), { artist: 'Retro', album: 'Wave', title: 'Pulse', track: '1', genre: 'Synthwave', date: '2023' });
  tone(path.join(root, 'Folk', 'Woods', '01 - Pine.flac'), { artist: 'Folk', album: 'Woods', title: 'Pine', track: '1', genre: 'Folk', date: '1970' });
  await addLibrary(env, admin, 'music', 'music');
}, 60_000);
afterAll(async () => {
  await env.cleanup();
});

describe('radio', () => {
  it('starts from a track with that track, then fills up from the library', async () => {
    const id = await trackId('Afterglow');
    const res = await call('POST', '/api/music/radio', { kind: 'track', id, count: 5 });
    expect(res.statusCode).toBe(200);
    const tracks = res.json().tracks as Array<{ id: number; title: string }>;
    expect(tracks[0].id).toBe(id);
    expect(tracks).toHaveLength(5);
    expect(new Set(tracks.map((t) => t.id)).size).toBe(5);
    // ListenBrainz is off: nothing asked.
    expect(calls.some((c) => c.includes('listenbrainz'))).toBe(false);
  });

  it('leaves out what is excluded, so the player can ask for more', async () => {
    const id = await trackId('Afterglow');
    const all = (await call('GET', '/api/music/tracks')).json().items as Array<{ id: number }>;
    const exclude = all.map((t) => t.id).filter((t) => t !== id);
    const res = (await call('POST', '/api/music/radio', { kind: 'track', id, exclude })).json();
    expect(res.tracks.map((t: { id: number }) => t.id)).toEqual([id]);
    expect((await call('POST', '/api/music/radio', { kind: 'track', id, exclude: [...exclude, id] })).json().tracks).toEqual([]);
    const more = (await call('POST', '/api/music/radio', { kind: 'track', id, exclude: [id], count: 3 })).json();
    expect(more.tracks.map((t: { id: number }) => t.id)).not.toContain(id);
    expect(more.tracks).toHaveLength(3);
  });

  it('starts from an album or an artist with one of theirs', async () => {
    const albums = (await call('GET', '/api/music/albums')).json().items as Array<{ id: number; title: string }>;
    const glass = albums.find((a) => a.title === 'Glass')!;
    const fromAlbum = (await call('POST', '/api/music/radio', { kind: 'album', id: glass.id, count: 3 })).json().tracks;
    expect(['Glass', 'Shade']).toContain(fromAlbum[0].title);
    const lunar = env.ctx.db.select().from(musicArtists).where(eq(musicArtists.name, 'Lunar Avenue')).get()!;
    const fromArtist = (await call('POST', '/api/music/radio', { kind: 'artist', id: lunar.id, count: 3 })).json().tracks;
    expect(['Afterglow', 'Night Drive', 'Undertow']).toContain(fromArtist[0].title);
  });

  it('offers no radios until this profile listened enough, and says how far along it is', async () => {
    const pine = await trackId('Pine');
    expect((await call('POST', '/api/music/plays', { trackId: pine })).statusCode).toBe(200);
    const overview = (await call('GET', '/api/music')).json();
    // A bit of everything is not a radio for you: nothing until 50 tracks of 8 artists.
    expect(overview.radio).toEqual({ ready: false, plays: 1, artists: 1, needPlays: RADIO_MIN_PLAYS, needArtists: RADIO_MIN_ARTISTS });
    expect(overview.radioArtists).toEqual([]);
    expect(overview.radioGenres).toEqual([]);
    // Starting a radio yourself from a track, album or artist still works.
    expect((await call('POST', '/api/music/radio', { kind: 'track', id: pine, count: 2 })).json().tracks).toHaveLength(2);
  });

  it('after enough listening: radios for the genres and artists played most, with their own covers', async () => {
    const { db } = env.ctx;
    const lib = db.select().from(musicAlbums).get()!.libraryId;
    // Six more artists with Synthwave tracks (so the genre has enough tracks here), each played.
    const extra: number[] = [];
    const fakeTracks: number[] = [];
    for (let i = 1; i <= 6; i++) {
      const artist = db.insert(musicArtists).values({ libraryId: lib, key: `wave ${i}`, name: `Wave ${i}`, sortName: `wave ${i}` }).returning().get();
      extra.push(artist.id);
      const albumRow = db.insert(musicAlbums).values({ libraryId: lib, artistId: artist.id, key: `wave ${i}`, title: `Waves ${i}`, sortTitle: `waves ${i}`, genre: 'Synthwave', fetchedCover: `wave-${i}.jpg` }).returning().get();
      for (let n = 1; n <= 2; n++) {
        const track = db
          .insert(musicTracks)
          .values({ libraryId: lib, albumId: albumRow.id, artistId: artist.id, artistName: artist.name, title: `Wave ${i}.${n}`, path: `/nowhere/wave-${i}-${n}.flac`, size: 1, mtimeMs: 1 })
          .returning()
          .get();
        fakeTracks.push(track.id);
      }
    }
    try {
      const now = Date.now();
      for (const [i, id] of fakeTracks.entries()) db.insert(musicPlays).values({ userId: 1, trackId: id, count: i < 2 ? 10 : 4, playedAt: now }).onConflictDoNothing().run();
      for (const title of ['Afterglow', 'Glass']) db.insert(musicPlays).values({ userId: 1, trackId: await trackId(title), count: 3, playedAt: now }).onConflictDoNothing().run();
      const overview = (await call('GET', '/api/music')).json();
      expect(overview.radio).toMatchObject({ ready: true });
      expect(overview.radio.artists).toBeGreaterThanOrEqual(RADIO_MIN_ARTISTS);
      expect(overview.radio.plays).toBeGreaterThanOrEqual(RADIO_MIN_PLAYS);
      // Synthwave is what is played most (and has enough tracks); Jazz and Folk have too few tracks here.
      expect(overview.radioGenres.map((g: { genre: string }) => g.genre)).toEqual(['synthwave']);
      expect(overview.radioGenres[0]).toMatchObject({ name: 'Synthwave', tracks: 16, cover: expect.stringContaining('/api/music/albums/') });
      // Only artists that were played, most played first, each with a cover of their own.
      const radio = overview.radioArtists as Array<{ name: string; cover: string | null }>;
      expect(radio[0].name).toBe('Wave 1');
      expect(radio.map((a) => a.name)).not.toContain('Retro');
      const covers = radio.map((a) => a.cover).filter(Boolean);
      expect(covers.length).toBeGreaterThanOrEqual(6);
      expect(new Set(covers).size).toBe(covers.length);

      // The genre radio plays that genre first.
      const res = await call('POST', '/api/music/radio', { kind: 'genre', genre: 'Synthwave', count: 6 });
      expect(res.statusCode).toBe(200);
      const tracks = res.json().tracks as Array<{ id: number }>;
      expect(tracks).toHaveLength(6);
      const synth = new Set([...fakeTracks, await trackId('Afterglow'), await trackId('Night Drive'), await trackId('Undertow'), await trackId('Pulse')]);
      expect(synth.has(tracks[0].id)).toBe(true);
      expect((await call('POST', '/api/music/radio', { kind: 'genre', genre: 'Polka' })).statusCode).toBe(404);
      expect((await call('POST', '/api/music/radio', { kind: 'genre', genre: '' })).statusCode).toBe(400);
      expect((await call('POST', '/api/music/radio', { kind: 'genre', id: 1 })).statusCode).toBe(400);
    } finally {
      db.delete(musicPlays).where(inArray(musicPlays.trackId, fakeTracks)).run();
      db.delete(musicTracks).where(inArray(musicTracks.id, fakeTracks)).run();
      db.delete(musicAlbums).where(inArray(musicAlbums.artistId, extra)).run();
      db.delete(musicArtists).where(inArray(musicArtists.id, extra)).run();
    }
  });

  it('gives every artist the cover and album count of their own albums', async () => {
    // Each album its own cover: the artist list must not hand all artists the same one.
    for (const album of env.ctx.db.select().from(musicAlbums).all()) {
      env.ctx.db.update(musicAlbums).set({ fetchedCover: `cover-${album.id}.jpg` }).where(eq(musicAlbums.id, album.id)).run();
    }
    const albums = env.ctx.db.select().from(musicAlbums).all();
    const own = (artistId: number) => albums.filter((a) => a.artistId === artistId).map((a) => `/api/music/albums/${a.id}/cover`);
    const byName = new Map(env.ctx.db.select().from(musicArtists).all().map((a) => [a.name, a.id]));
    const list = (await call('GET', '/api/music/artists')).json().items as Array<{ name: string; cover: string | null; albums: number }>;
    expect(list.map((a) => a.name).sort()).toEqual(['Folk', 'Lunar Avenue', 'Mira K', 'Retro']);
    for (const a of list) expect(own(byName.get(a.name)!)).toContain(a.cover);
    expect(list.find((a) => a.name === 'Lunar Avenue')!.albums).toBe(2);
  });

  it('checks what it gets, and a kids profile hears nothing', async () => {
    expect((await call('POST', '/api/music/radio', { kind: 'track', id: 999_999 })).statusCode).toBe(404);
    expect((await call('POST', '/api/music/radio', { kind: 'song', id: 1 })).statusCode).toBe(400);
    expect((await call('POST', '/api/music/radio', { kind: 'track', id: 1, count: 500 })).statusCode).toBe(400);
    expect((await call('POST', '/api/music/radio', { kind: 'track', id: 1, extra: true })).statusCode).toBe(400);
    expect((await env.app.inject({ method: 'POST', url: '/api/music/radio', payload: { kind: 'track', id: 1 } })).statusCode).toBe(401);
  });
});

describe('genres', () => {
  it('lists the genres here, most albums first, with counts', async () => {
    const res = await call('GET', '/api/music/genres');
    expect(res.statusCode).toBe(200);
    const items = res.json().items as Array<{ genre: string; name: string; albums: number; tracks: number; cover: string | null }>;
    expect(items.map((g) => g.genre)).toEqual(['synthwave', 'jazz', 'folk']);
    expect(items[0]).toMatchObject({ name: 'Synthwave', albums: 3, tracks: 4 });
    expect(items.find((g) => g.genre === 'jazz')).toMatchObject({ albums: 1, tracks: 2 });
  });

  it('opens one genre and its albums, written any way', async () => {
    const one = await call('GET', `/api/music/genres/${encodeURIComponent('SynthWave')}`);
    expect(one.statusCode).toBe(200);
    expect(one.json()).toMatchObject({ genre: 'synthwave', name: 'Synthwave', albums: 3 });
    const albums = (await call('GET', '/api/music/albums?genre=synthwave')).json() as { items: Array<{ title: string }>; total: number };
    expect(albums.total).toBe(3);
    expect(albums.items.map((a) => a.title).sort()).toEqual(['Neon Tides', 'Tidal', 'Wave']);
    expect((await call('GET', '/api/music/albums?genre=polka')).json().total).toBe(0);
  });

  it('checks what it gets', async () => {
    expect((await call('GET', '/api/music/genres/polka')).statusCode).toBe(404);
    expect([400, 414]).toContain((await call('GET', `/api/music/genres/${'x'.repeat(101)}`)).statusCode);
    expect((await call('GET', '/api/music/genres?x=1')).statusCode).toBe(400);
    expect((await env.app.inject({ method: 'GET', url: '/api/music/genres' })).statusCode).toBe(401);
  });
});

describe('ListenBrainz and new music', () => {
  it('is off until an administrator turns it on, after one check', async () => {
    expect((await call('GET', '/api/admin/listenbrainz')).json()).toMatchObject({ enabled: false, discover: 'auto', perWeek: 10 });
    const { cookie } = await createUser(env.app, admin, 'viewer');
    expect((await call('GET', '/api/admin/listenbrainz', undefined, cookie)).statusCode).toBe(403);
    expect((await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'auto', perWeek: 10 }, cookie)).statusCode).toBe(403);
    expect((await call('GET', '/api/admin/music/discoveries', undefined, cookie)).statusCode).toBe(403);
    expect((await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'auto', perWeek: 0 })).statusCode).toBe(400);
    expect((await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'always', perWeek: 5 })).statusCode).toBe(400);
    listenbrainzDown = true;
    expect((await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'suggest', perWeek: 2 })).statusCode).toBe(502);
    listenbrainzDown = false;
    // Without Lidarr there is nothing to discover yet.
    const on = await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'suggest', perWeek: 2 });
    expect(on.json()).toMatchObject({ enabled: true, discover: 'suggest', perWeek: 2, status: { lidarr: false } });
    expect((await call('POST', '/api/admin/music/discoveries/run')).statusCode).toBe(409);
  });

  it('plays similar artists on the radio, asking ListenBrainz straight from this server', async () => {
    calls = [];
    const id = await trackId('Afterglow');
    for (let i = 0; i < 4; i++) {
      const tracks = (await call('POST', '/api/music/radio', { kind: 'track', id, count: 2 })).json().tracks as Array<{ title: string }>;
      expect(tracks).toHaveLength(2);
    }
    const asked = calls.filter((c) => c.includes('listenbrainz'));
    // Asked once; kept after that.
    expect(asked).toEqual(['GET labs.api.listenbrainz.org/similar-artists/json']);
    expect((await call('GET', '/api/admin/listenbrainz')).json().status).toMatchObject({ artists: 1, similar: 3, error: null });
  });

  it('suggests artists like the ones here that are not here yet, with an album', async () => {
    await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686', apiKey: KEY });
    await call('PUT', '/api/admin/lidarr', { url: 'http://lidarr.local:8686', qualityProfileId: 1, metadataProfileId: 2, rootFolder: '/music' });
    added = [];
    // Listening starts a round by itself (not only every 6 hours).
    await call('POST', '/api/music/plays', { trackId: await trackId('Afterglow') });
    await vi.waitFor(() => expect(env.ctx.musicDiscovery.lastRound()).toMatchObject({ found: 2, note: null }));
    const list = (await call('GET', '/api/admin/music/discoveries')).json();
    expect(list.lastRound).toMatchObject({ found: 2, sent: 0 });
    expect(list).toMatchObject({ active: true, discover: 'suggest', perWeek: 2, sentThisWeek: 0 });
    const bloom = list.items.find((i: { artist: string }) => i.artist === 'Static Bloom');
    // The newest studio album; the artist already in Lidarr and the ones here are left out.
    expect(bloom).toMatchObject({ title: 'Midnight Static', year: 2022, albumMbid: NEW_ALBUM, state: 'suggested', because: 'Lunar Avenue' });
    expect(bloom.cover).toContain('/api/music/requests/cover?url=');
    expect(list.items.map((i: { artist: string }) => i.artist).sort()).toEqual(['Glass Echo', 'Static Bloom']);
    // Suggest only: nothing went to Lidarr.
    expect(added).toEqual([]);
    // A second round finds nothing new, and says so.
    expect((await call('POST', '/api/admin/music/discoveries/run')).json()).toEqual({ found: 0 });
    expect(env.ctx.musicDiscovery.lastRound()).toMatchObject({ found: 0, note: 'nothing-new' });
    // Another track right after: no new round (at most one every half hour while listening).
    calls = [];
    await call('POST', '/api/music/plays', { trackId: await trackId('Afterglow') });
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.filter((c) => c.includes('lidarr'))).toEqual([]);
  });

  it('lets an administrator send or dismiss a suggestion', async () => {
    const items = (await call('GET', '/api/admin/music/discoveries')).json().items as Array<{ id: number; artist: string }>;
    const bloom = items.find((i) => i.artist === 'Static Bloom')!;
    const echo = items.find((i) => i.artist === 'Glass Echo')!;
    const sent = await call('POST', `/api/admin/music/discoveries/${bloom.id}/send`);
    expect(sent.json()).toMatchObject({ state: 'sent' });
    expect(added).toEqual([NEW_ALBUM]);
    expect((await call('POST', `/api/admin/music/discoveries/${bloom.id}/send`)).statusCode).toBe(409);
    expect((await call('POST', `/api/admin/music/discoveries/${bloom.id}/dismiss`)).statusCode).toBe(409);
    expect((await call('POST', `/api/admin/music/discoveries/${echo.id}/dismiss`)).json()).toMatchObject({ state: 'dismissed' });
    expect((await call('POST', '/api/admin/music/discoveries/abc/send')).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/music/discoveries/999999/send')).statusCode).toBe(404);
    const after = (await call('GET', '/api/admin/music/discoveries')).json();
    expect(after.sentThisWeek).toBe(1);
    expect(after.items.map((i: { artist: string }) => i.artist)).toEqual(['Static Bloom']);
  });

  it('sends to Lidarr by itself in automatic mode, up to the limit per week', async () => {
    const { db } = env.ctx;
    db.delete(musicDiscoveries).run();
    added = [];
    await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'auto', perWeek: 1 });
    await env.ctx.musicDiscovery.run();
    // Two found, one sent (the best match), the other waits as a suggestion.
    expect(added).toHaveLength(1);
    const rows = db.select().from(musicDiscoveries).all();
    expect(rows.filter((r) => r.state === 'sent')).toHaveLength(1);
    expect(rows.filter((r) => r.state === 'suggested')).toHaveLength(1);
    await env.ctx.musicDiscovery.run();
    expect(added).toHaveLength(1);
    // The week is full: the administrator sees why nothing went.
    expect(env.ctx.musicDiscovery.lastRound()).toMatchObject({ sent: 0, note: 'week-limit' });
    expect((await call('GET', '/api/admin/listenbrainz')).json().status.lastRound).toMatchObject({ note: 'week-limit' });
    // Off: no more rounds.
    await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'off', perWeek: 1 });
    expect(env.ctx.musicDiscovery.active()).toBe(false);
  });
  it('finds the MusicBrainz id of a played artist without one in Lidarr, so their listening counts too', async () => {
    const { db } = env.ctx;
    await call('PUT', '/api/admin/listenbrainz', { enabled: true, discover: 'suggest', perWeek: 10 });
    expect(db.select().from(musicArtists).where(eq(musicArtists.name, 'Retro')).get()!.mbid).toBeNull();
    db.insert(musicPlays).values({ userId: 1, trackId: await trackId('Pulse'), count: 5, playedAt: Date.now() }).onConflictDoNothing().run();
    await env.ctx.musicDiscovery.run();
    // Only the exact name counts ("Retro Kids" is someone else).
    expect(db.select().from(musicArtists).where(eq(musicArtists.name, 'Retro')).get()!.mbid).toBe(RETRO);
    const ghost = db.select().from(musicDiscoveries).where(eq(musicDiscoveries.artistMbid, GHOST)).get();
    expect(ghost).toMatchObject({ state: 'suggested', albumMbid: GHOST_ALBUM, because: 'Retro' });
  });
});
