import { describe, expect, it, vi } from 'vitest';
import { appendRadio, genreHref, genresIn, musicGreeting, queuedIds, quickPicks, wantsMore, albumFrom, albumGrid, countsAsPlayed, cycleRepeat, discGroups, emptyQueue, enqueue, musicApi, NoMusicEndpointError, nextIndex, previousRestarts, trackSource, playList, previousIndex, qualityLabel, removeAt, tvMusicLayout, toggleShuffle, trackTime, type MusicAlbumCard, type MusicPlayback, type MusicTrack } from './music';
import { createApi } from './api';

const track = (id: number, extra: Partial<MusicTrack> = {}): MusicTrack => ({
  id, title: `Track ${id}`, artist: 'Artist', artistId: 1, albumId: 1, album: 'Album', disc: 1, number: id, durationSec: 200,
  codec: 'flac', bitDepth: 16, sampleRate: 44100, lossless: true, cover: null, playable: true, favorite: false, ...extra,
});
const ids = (tracks: MusicTrack[]) => tracks.map((t) => t.id);
const list = [track(1), track(2), track(3), track(4)];
// A "random" that always picks the last place: shuffling reverses the order.
const last = () => 0.999;

describe('music queue', () => {
  it('plays a list from the chosen track and leaves out what cannot be read', () => {
    const q = playList(emptyQueue, [...list, track(5, { playable: false })], 3);
    expect(ids(q.tracks)).toEqual([1, 2, 3, 4]);
    expect(q.index).toBe(2);
    expect(playList(emptyQueue, [track(9, { playable: false })], null)).toBe(emptyQueue);
  });

  it('with shuffle on, the chosen track goes first and the rest is mixed', () => {
    const q = playList({ ...emptyQueue, shuffle: true }, list, 2, last);
    expect(q.index).toBe(0);
    expect(q.tracks[0]!.id).toBe(2);
    expect(ids(q.tracks).sort()).toEqual([1, 2, 3, 4]);
    expect(ids(q.original)).toEqual([1, 2, 3, 4]);
  });

  it('adds after the current track or at the end, and starts an empty queue', () => {
    const q = playList(emptyQueue, list, 2);
    expect(ids(enqueue(q, [track(9)], true).tracks)).toEqual([1, 2, 9, 3, 4]);
    expect(ids(enqueue(q, [track(9)], false).tracks)).toEqual([1, 2, 3, 4, 9]);
    const fresh = enqueue(emptyQueue, [track(9)], false);
    expect(fresh.index).toBe(0);
    expect(ids(fresh.tracks)).toEqual([9]);
  });

  it('takes a place out but never the one playing, and keeps the current track', () => {
    const q = playList(emptyQueue, list, 3);
    expect(removeAt(q, 2)).toBe(q);
    const before = removeAt(q, 0);
    expect(ids(before.tracks)).toEqual([2, 3, 4]);
    expect(before.tracks[before.index]!.id).toBe(3);
    const after = removeAt(q, 3);
    expect(ids(after.tracks)).toEqual([1, 2, 3]);
    expect(after.index).toBe(2);
  });

  it('goes on, stops at the end, or repeats', () => {
    const q = playList(emptyQueue, list, 4);
    expect(nextIndex(q, true)).toBeNull();
    expect(nextIndex({ ...q, repeat: 'all' }, true)).toBe(0);
    expect(nextIndex({ ...q, repeat: 'one' }, true)).toBe(3);
    // "Next" by hand skips a track even with repeat one.
    expect(nextIndex({ ...q, index: 1, repeat: 'one' }, false)).toBe(2);
    expect(nextIndex(emptyQueue, true)).toBeNull();
    expect(previousIndex({ ...q, index: 0 })).toBe(0);
    expect(previousIndex({ ...q, index: 0, repeat: 'all' })).toBe(3);
    expect(previousIndex({ ...q, index: 2 })).toBe(1);
    expect([cycleRepeat('off'), cycleRepeat('all'), cycleRepeat('one')]).toEqual(['all', 'one', 'off']);
  });

  it('shuffle on keeps the current track first; off goes back to the order, at the same track', () => {
    const q = playList(emptyQueue, list, 3);
    const on = toggleShuffle(q, last);
    expect(on.shuffle).toBe(true);
    expect(on.tracks[on.index]!.id).toBe(3);
    expect(on.index).toBe(0);
    const off = toggleShuffle(on);
    expect(ids(off.tracks)).toEqual([1, 2, 3, 4]);
    expect(off.tracks[off.index]!.id).toBe(3);
  });

  it('writes times and quality', () => {
    expect(trackTime(187)).toBe('3:07');
    expect(trackTime(3727)).toBe('1:02:07');
    expect(trackTime(null)).toBe('0:00');
    expect(qualityLabel(track(1, { bitDepth: 24, sampleRate: 96000 }))).toBe('FLAC 24-bit / 96 kHz');
    expect(qualityLabel(track(1, { sampleRate: 44100 }))).toBe('FLAC 16-bit / 44.1 kHz');
    expect(qualityLabel(track(1, { codec: 'mp3', lossless: false }))).toBe('MP3');
    expect(qualityLabel(track(1, { codec: 'pcm_s16le' }))).toBe('WAV 16-bit / 44.1 kHz');
    expect(qualityLabel(track(1, { codec: null }))).toBeNull();
  });
});

const api = createApi({ baseUrl: 'https://relay.example.com', token: 'app-token', userAgent: 'VidaluneApp/test' });
const info = (extra: Partial<MusicPlayback> = {}): MusicPlayback => ({
  trackId: 7, direct: true, streamUrl: '/api/music/tracks/7/stream', durationSec: 200,
  directPlayback: {
    endpoints: [{ type: 'lan', url: 'https://home.example.com:32400' }, { type: 'public', url: 'https://abc.media.vidalune.com:32400' }],
    atHome: true, token: 'tok',
  },
  ...extra,
});

describe('where a track plays from in the app', () => {
  it('plays from the server\'s own address with a token, never from the address of vidalune.com', async () => {
    const asked: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      asked.push(String(url));
      return new Response(null, { status: String(url).startsWith('https://home.') ? 200 : 503 });
    }) as unknown as typeof fetch;
    const source = await trackSource(api, info(), '/api/music/albums/3/cover', fetchImpl);
    expect(source.uri).toBe('https://home.example.com:32400/api/music/tracks/7/stream?cast=tok');
    expect(source.artworkUrl).toBe('https://home.example.com:32400/api/music/albums/3/cover?cast=tok');
    expect(asked.every((u) => !u.startsWith('https://relay.'))).toBe(true);
  });

  it('away from home the public address goes first; nothing answers: it says so', async () => {
    const ok = vi.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    const away = await trackSource(api, info({ directPlayback: { ...info().directPlayback!, atHome: false } }), null, ok);
    expect(away.uri).toBe('https://abc.media.vidalune.com:32400/api/music/tracks/7/stream?cast=tok');
    expect(away.artworkUrl).toBeNull();
    const down = vi.fn(async () => new Response(null, { status: 503 })) as unknown as typeof fetch;
    await expect(trackSource(api, info(), null, down)).rejects.toBeInstanceOf(NoMusicEndpointError);
    await expect(trackSource(api, info({ directPlayback: { endpoints: [], atHome: true, token: 'tok' } }), null, ok)).rejects.toBeInstanceOf(NoMusicEndpointError);
  });

  it('a server without its own addresses plays from the address the app uses', async () => {
    const none = vi.fn() as unknown as typeof fetch;
    const source = await trackSource(api, info({ directPlayback: undefined, streamUrl: '/api/music/tracks/7/stream?format=aac' }), null, none);
    expect(source.uri).toBe('https://relay.example.com/api/music/tracks/7/stream?format=aac');
    expect(none).not.toHaveBeenCalled();
  });
});

describe('music in the app', () => {
  it('counts a play after 30 seconds or half a short track', () => {
    expect(countsAsPlayed(29, 300)).toBe(false);
    expect(countsAsPlayed(30, 300)).toBe(true);
    expect(countsAsPlayed(20, 40)).toBe(true);
    expect(countsAsPlayed(19, 40)).toBe(false);
    expect(countsAsPlayed(30, null)).toBe(true);
  });

  it('previous restarts the track after 3 seconds', () => {
    expect(previousRestarts(2)).toBe(false);
    expect(previousRestarts(4)).toBe(true);
  });

  it('asks the server with the right addresses and keeps the album\'s track list apart', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
      return new Response(JSON.stringify({ items: [], total: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const music = musicApi(createApi({ baseUrl: 'https://s.example.com', token: 't', userAgent: 'x', fetchImpl }));
    await music.albums({ q: 'neon tides', sort: 'added', favorites: true, limit: 50 });
    await music.tracks({ favorites: false });
    await music.favorite('album', 4, false);
    await music.genres();
    await music.genre('dream pop');
    await music.albums({ genre: 'jazz', limit: 500 });
    expect(calls).toEqual([
      'GET https://s.example.com/api/music/albums?q=neon%20tides&sort=added&favorites=1&limit=50',
      'GET https://s.example.com/api/music/tracks',
      'DELETE https://s.example.com/api/music/favorites/album/4',
      'GET https://s.example.com/api/music/genres',
      'GET https://s.example.com/api/music/genres/dream%20pop',
      'GET https://s.example.com/api/music/albums?genre=jazz&limit=500',
    ]);
    const album = albumFrom({ id: 4, title: 'A', artist: 'B', artistId: 1, year: null, compilation: false, tracks: list, cover: null, favorite: false, addedAt: 0, genre: null, durationSec: 800, discs: 1 } as never);
    expect(album.tracks).toBe(4);
    expect(album.trackList).toHaveLength(4);
  });
});

describe('album grid', () => {
  it('two covers across on a phone, more on a tablet, always within the screen', () => {
    const phone = albumGrid(390);
    expect(phone.columns).toBe(2);
    expect(phone.itemWidth * 2 + phone.gap + 32).toBeLessThanOrEqual(390);
    expect(albumGrid(800).columns).toBe(4);
    expect(albumGrid(1280).columns).toBe(5);
    expect(albumGrid(390).shelfWidth).toBe(148);
    expect(albumGrid(1280).shelfWidth).toBe(180);
  });
});

describe('music overview on a TV', () => {
  it('large covers for the quick picks, smaller ones on the shelves, five picks visible on a 960 wide TV', () => {
    const tv = tvMusicLayout(960);
    expect(tv.pick).toBe(192);
    expect(tv.shelf).toBe(154);
    expect(tv.pick).toBeGreaterThan(tv.shelf);
    expect(tvMusicLayout(400).pick).toBe(160);
  });
});

describe('discs', () => {
  it('groups an album\'s tracks per disc, in the order they come', () => {
    const groups = discGroups([track(1, { disc: 1 }), track(2, { disc: 1 }), track(3, { disc: 2 })]);
    expect(groups.map((g) => [g.disc, ids(g.tracks)])).toEqual([[1, [1, 2]], [2, [3]]]);
    expect(discGroups([track(1, { disc: null }), track(2, { disc: null })])).toHaveLength(1);
  });
});

describe('music radio', () => {
  it('asks for more near the end of the list, only when it should keep playing and not on repeat', () => {
    const q = playList(emptyQueue, list, 3);
    expect(wantsMore(q, true)).toBe(true);
    expect(wantsMore(q, false)).toBe(false);
    expect(wantsMore({ ...q, repeat: 'all' }, true)).toBe(false);
    expect(wantsMore(playList(emptyQueue, list, 1), true)).toBe(false);
    expect(wantsMore(emptyQueue, true)).toBe(false);
  });

  it('adds only new, playable radio tracks at the end', () => {
    const q = playList(emptyQueue, list, 1);
    const more = appendRadio(q, [track(2), track(5), track(6, { playable: false })]);
    expect(ids(more.tracks)).toEqual([1, 2, 3, 4, 5]);
    expect(more.index).toBe(q.index);
    expect(appendRadio(q, [track(1)])).toBe(q);
    expect(queuedIds(more)).toEqual([1, 2, 3, 4, 5]);
  });

  it('asks the server for a radio with what was played already', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')) });
      return new Response(JSON.stringify({ tracks: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const music = musicApi(createApi({ baseUrl: 'https://s.example.com', token: 't', userAgent: 'x', fetchImpl }));
    await music.radio({ kind: 'artist', id: 3 });
    await music.radio({ kind: 'track', id: 7 }, [1, 2]);
    await music.radio({ kind: 'genre', genre: 'synthwave' });
    expect(calls).toEqual([
      { url: 'https://s.example.com/api/music/radio', body: { kind: 'artist', id: 3, count: 20 } },
      { url: 'https://s.example.com/api/music/radio', body: { kind: 'track', id: 7, count: 20, exclude: [1, 2] } },
      { url: 'https://s.example.com/api/music/radio', body: { kind: 'genre', genre: 'synthwave', count: 20 } },
    ]);
  });

  it('greets by the time of day and picks albums for the top', () => {
    expect([musicGreeting(8), musicGreeting(14), musicGreeting(21), musicGreeting(3)]).toEqual(['music.greetMorning', 'music.greetAfternoon', 'music.greetEvening', 'music.greetNight']);
    const album = (id: number) => ({ id, title: `A${id}` }) as MusicAlbumCard;
    expect(quickPicks([album(1), album(2)], [album(2), album(3)]).map((a) => a.id)).toEqual([1, 2, 3]);
    expect(quickPicks([], [1, 2, 3, 4, 5, 6, 7].map(album)).map((a) => a.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('genres in a tag', () => {
  it('reads them as the server does, each once, with a shown name', () => {
    expect(genresIn('Synthwave; Dream-Pop / synthwave')).toEqual([{ genre: 'synthwave', name: 'Synthwave' }, { genre: 'dream pop', name: 'Dream Pop' }]);
    expect(genresIn(null)).toEqual([]);
    expect(genreHref('dream pop')).toBe('/music/genre/dream%20pop');
  });
});
