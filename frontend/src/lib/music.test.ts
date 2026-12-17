import { describe, expect, it, vi } from 'vitest';
import { cycleRepeat, genreHref, genresIn, musicGreeting, quickPicks, emptyQueue, enqueue, musicSource, nextIndex, playList, previousIndex, qualityLabel, removeAt, toggleShuffle, trackTime, type MusicAlbumCard, type MusicPlayback, type MusicTrack } from './music';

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

describe('where a track plays from', () => {
  const info = (endpoints: Array<{ type: string; url: string }>, atHome = false): MusicPlayback =>
    ({ direct: true, streamUrl: '/api/music/tracks/7/stream', durationSec: 200, directPlayback: { endpoints, atHome, token: 'tok' } }) as unknown as MusicPlayback;

  it('on the server itself it plays from the page', async () => {
    const fetchImpl = vi.fn();
    await expect(musicSource(info([]), 'http://192.168.1.5:8080', fetchImpl)).resolves.toBe('/api/music/tracks/7/stream');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('through app.vidalune.com it plays from the server\'s own address with a token, never from vidalune.com', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const url = await musicSource(info([{ type: 'public', url: 'https://abc.media.vidalune.com:32400' }]), 'https://app.vidalune.com', fetchImpl as unknown as typeof fetch);
    expect(url).toBe('https://abc.media.vidalune.com:32400/api/music/tracks/7/stream?cast=tok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('through app.vidalune.com without a reachable address it says so instead of going through vidalune.com', async () => {
    const down = vi.fn(async () => { throw new TypeError('offline'); });
    await expect(musicSource(info([{ type: 'public', url: 'https://abc.media.vidalune.com:32400' }]), 'https://app.vidalune.com', down as unknown as typeof fetch)).rejects.toThrow('direct');
    await expect(musicSource(info([]), 'https://app.vidalune.com', down as unknown as typeof fetch)).rejects.toThrow('direct');
    // A bare address cannot carry the certificate: never tried from app.vidalune.com.
    await expect(musicSource(info([{ type: 'lan', url: 'https://192.168.1.5:32400' }], true), 'https://app.vidalune.com', down as unknown as typeof fetch)).rejects.toThrow('direct');
  });

  it('the home address is only tried at home', async () => {
    const fetchImpl = vi.fn(async (url: URL) => new Response(null, { status: url.hostname.endsWith('-home.media.vidalune.com') ? 200 : 500 }));
    const endpoints = [{ type: 'lan', url: 'https://abc-home.media.vidalune.com:32400' }, { type: 'public', url: 'https://abc.media.vidalune.com:32400' }];
    await expect(musicSource(info(endpoints, true), 'https://app.vidalune.com', fetchImpl as unknown as typeof fetch)).resolves.toContain('abc-home');
    await expect(musicSource(info(endpoints, false), 'https://app.vidalune.com', fetchImpl as unknown as typeof fetch)).rejects.toThrow('direct');
  });
});

describe('music overview', () => {
  it('greets by the time of day', () => {
    expect(musicGreeting(8)).toBe('music.greetMorning');
    expect(musicGreeting(12)).toBe('music.greetAfternoon');
    expect(musicGreeting(20)).toBe('music.greetEvening');
    expect(musicGreeting(2)).toBe('music.greetNight');
    expect(musicGreeting(5)).toBe('music.greetMorning');
  });

  it('quick picks: played first, then added, each album once, at most the maximum', () => {
    const album = (id: number) => ({ id, title: `A${id}` }) as MusicAlbumCard;
    expect(quickPicks([album(1), album(2)], [album(2), album(3)]).map((a) => a.id)).toEqual([1, 2, 3]);
    expect(quickPicks([], [1, 2, 3, 4, 5].map(album), 4).map((a) => a.id)).toEqual([1, 2, 3, 4]);
  });
});

describe('genres in a tag', () => {
  it('reads them as the server does, each once, with a shown name', () => {
    expect(genresIn('Synthwave; Dream-Pop / synthwave')).toEqual([{ genre: 'synthwave', name: 'Synthwave' }, { genre: 'dream pop', name: 'Dream Pop' }]);
    expect(genresIn(null)).toEqual([]);
    expect(genreHref('dream pop')).toBe('/music/genres/dream%20pop');
  });
});
