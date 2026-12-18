import { describe, expect, it, vi } from 'vitest';
import type { MusicTrack, QueueState } from './music';
import {
  browserName,
  controlled,
  livePosition,
  newDeviceId,
  queueFromTake,
  RemoteLink,
  remoteState,
  retryDelay,
  stateKey,
  takeCommand,
  TAKE_MAX,
  tapDevice,
  type RemoteDevice,
  type RemoteState,
  type RemoteView,
} from './musicRemote';

const track = (id: number, extra: Partial<MusicTrack> = {}): MusicTrack => ({
  id,
  title: `Track ${id}`,
  artist: 'Artist',
  artistId: 1,
  albumId: 1,
  album: 'Album',
  disc: 1,
  number: id,
  durationSec: 200,
  codec: 'flac',
  bitDepth: 16,
  sampleRate: 44100,
  lossless: true,
  cover: null,
  playable: true,
  favorite: false,
  ...extra,
});

const queueOf = (count: number, index: number): QueueState => {
  const tracks = Array.from({ length: count }, (_, i) => track(i + 1));
  return { tracks, original: tracks, index, shuffle: false, repeat: 'off' };
};

const state = (extra: Partial<RemoteState> = {}): RemoteState => ({
  track: track(1),
  playing: true,
  position: 10,
  duration: 200,
  at: 1000,
  shuffle: false,
  repeat: 'off',
  upNext: [],
  volume: 1,
  ...extra,
});

const device = (id: string, extra: Partial<RemoteDevice> = {}): RemoteDevice => ({ id, name: id, kind: 'web', state: null, self: false, ...extra });

describe('music remote', () => {
  it('makes device ids the server accepts', () => {
    expect(newDeviceId()).toMatch(/^[a-z0-9]{20}$/);
  });

  it('tells what plays, with the next five tracks, and nothing without a track', () => {
    const s = remoteState(queueOf(10, 2), true, 30, 0, 0.5)!;
    expect(s.track?.id).toBe(3);
    expect(s.duration).toBe(200);
    expect(s.upNext.map((t) => t.id)).toEqual([4, 5, 6, 7, 8]);
    expect(remoteState({ ...queueOf(0, -1) }, false, 0, 0, null)).toBeNull();
  });

  it('changes the key only when what others see changes', () => {
    const a = remoteState(queueOf(3, 0), true, 10, 200, 1);
    const b = remoteState(queueOf(3, 0), true, 50, 200, 1);
    expect(stateKey(a)).toBe(stateKey(b));
    expect(stateKey(a)).not.toBe(stateKey(remoteState(queueOf(3, 0), false, 50, 200, 1)));
  });

  it('hands over at most TAKE_MAX tracks around the one playing, and plays on from there', () => {
    const queue = queueOf(TAKE_MAX + 200, 400);
    const take = takeCommand(queue, 42, true)!;
    expect(take.tracks).toHaveLength(TAKE_MAX);
    expect(take.tracks[take.index].id).toBe(401);
    const back = queueFromTake(take);
    expect(back.tracks[back.index].id).toBe(401);
    expect(take.position).toBe(42);
    expect(takeCommand(queueOf(0, -1), 0, false)).toBeNull();
  });

  it('skips tracks that cannot play when it takes a queue', () => {
    const take = { type: 'take' as const, tracks: [track(1, { playable: false }), track(2), track(3)], index: 2, position: 0, playing: true, shuffle: false, repeat: 'off' as const };
    const queue = queueFromTake(take);
    expect(queue.tracks.map((t) => t.id)).toEqual([2, 3]);
    expect(queue.tracks[queue.index].id).toBe(3);
  });

  it('runs the clock on while the other device plays, not past the end, and not while paused', () => {
    expect(livePosition(state(), 3000, 5000, 6000)).toBe(13);
    expect(livePosition(state({ position: 199 }), 10_000, 0, 0)).toBe(200);
    expect(livePosition(state({ playing: false }), 10_000, 0, 50_000)).toBe(10);
  });

  it('controls the picked device, else one that plays when nothing plays here', () => {
    const tv = device('tv', { state: state() });
    const phone = device('phone');
    const self = device('me', { self: true, state: state() });
    expect(controlled([self, phone, tv], null, false)?.id).toBe('tv');
    expect(controlled([self, phone, tv], null, true)).toBeNull();
    expect(controlled([self, phone, tv], 'phone', true)?.id).toBe('phone');
    expect(controlled([self, phone, tv], 'local', false)).toBeNull();
    expect(controlled([self, phone], 'gone', false)).toBeNull();
  });

  it('decides what a tap in the list does', () => {
    const self = device('me', { self: true });
    const tv = device('tv', { state: state() });
    const phone = device('phone');
    expect(tapDevice(self, tv, false)).toBe('pull');
    expect(tapDevice(self, null, true)).toBe('local');
    expect(tapDevice(phone, tv, false)).toBe('hand');
    expect(tapDevice(tv, null, true)).toBe('move');
    expect(tapDevice(tv, null, false)).toBe('control');
    expect(tapDevice(tv, tv, false)).toBe('control');
  });

  it('names a browser by browser and system', () => {
    const on = (b: string, o: string) => `${b} on ${o}`;
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', on)).toBe('Chrome on Windows');
    expect(browserName('Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36 Edg/130.0', on)).toBe('Edge on Windows');
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', on)).toBe('Safari on macOS');
    expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0', on)).toBe('Firefox on Linux');
    expect(browserName('curl', on)).toBe('Browser');
  });

  it('waits longer after each failure, at most half a minute', () => {
    expect(retryDelay(1)).toBe(2000);
    expect(retryDelay(10)).toBe(30_000);
  });
});

describe('RemoteLink', () => {
  const view = (extra: Partial<RemoteView> = {}): RemoteView => ({ version: 1, now: 0, devices: [device('me', { self: true })], commands: [], ...extra });

  it('reports, waits for changes and passes on commands', async () => {
    const posts: [string, unknown][] = [];
    const gets: string[] = [];
    let answered = false;
    const stopped: { link?: RemoteLink } = {};
    const onCommand = vi.fn(() => stopped.link?.stop(false));
    const link = new RemoteLink({
      api: {
        post: async <T,>(url: string, body?: unknown) => {
          posts.push([url, body]);
          return { ok: true } as T;
        },
        get: async <T,>(url: string) => {
          gets.push(url);
          if (answered) return new Promise<T>(() => undefined);
          answered = true;
          return view({ version: 3, commands: [{ command: { type: 'pause' }, from: 'tv' }] }) as T;
        },
      },
      id: 'me12345678',
      name: 'Chrome on Linux',
      kind: 'web',
      waitSec: 20,
      onView: () => undefined,
      onCommand,
    });
    stopped.link = link;
    link.start();
    await vi.waitFor(() => expect(onCommand).toHaveBeenCalledWith({ type: 'pause' }, 'tv'));
    expect(posts[0][0]).toBe('/api/music/remote/device');
    expect(gets[0]).toBe('/api/music/remote?device=me12345678');
  });

  it('reports again after a seek, but not while the time simply runs on', () => {
    let now = 0;
    const posts: unknown[] = [];
    const link = new RemoteLink({
      api: { post: async <T,>(_: string, body?: unknown) => (posts.push(body), { ok: true } as T), get: () => new Promise(() => undefined) },
      id: 'me12345678',
      name: 'x',
      kind: 'web',
      waitSec: 20,
      onView: () => undefined,
      onCommand: () => undefined,
      now: () => now,
    });
    const queue = queueOf(3, 0);
    link.update(remoteState(queue, true, 0, 200, 1));
    expect(posts).toHaveLength(1);
    now = 5000;
    link.update(remoteState(queue, true, 5, 200, 1));
    expect(posts).toHaveLength(1);
    link.update(remoteState(queue, true, 120, 200, 1));
    expect(posts).toHaveLength(2);
    now = 21_000;
    link.update(remoteState(queue, true, 136, 200, 1));
    expect(posts).toHaveLength(3);
  });

  it('leaves the list when it stops', async () => {
    const posts: string[] = [];
    const link = new RemoteLink({
      api: { post: async <T,>(url: string) => (posts.push(url), { ok: true } as T), get: () => new Promise(() => undefined) },
      id: 'me12345678',
      name: 'x',
      kind: 'web',
      waitSec: 20,
      onView: () => undefined,
      onCommand: () => undefined,
    });
    link.start();
    link.stop();
    await vi.waitFor(() => expect(posts).toContain('/api/music/remote/leave'));
  });
});
