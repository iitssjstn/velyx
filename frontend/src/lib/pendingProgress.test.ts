import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_KEPT, SpotKeeper, readSpots, spotOwner, type KeptSpot } from './pendingProgress';

const away = { status: 0 };
let list: KeptSpot[];
let now: number;
let keeper: SpotKeeper;
beforeEach(() => {
  list = [];
  now = 1_000_000_000_000;
  keeper = new SpotKeeper({ load: () => list, save: (next) => (list = next) }, (err) => (err as { status: number }).status === 0, () => now);
  keeper.owner = 'server1:7';
});
const heat = (positionSec: number) => ({ movieId: 3, positionSec, durationSec: 6000 });

describe('progress kept on the device', () => {
  it('keeps the last spot while the server is away and sends it with its age', async () => {
    const down = vi.fn(() => Promise.reject(away));
    expect(await keeper.save(heat(100), down)).toBe(false);
    now += 10_000;
    expect(await keeper.save(heat(110), down)).toBe(false);
    await keeper.save({ episodeId: 3, positionSec: 5, durationSec: 60 }, down);
    // One per title: the newest.
    expect(list.map((s) => s.positionSec)).toEqual([110, 5]);

    now += 20_500;
    const sent = vi.fn(() => Promise.resolve());
    expect(await keeper.flush(sent)).toBe(2);
    expect(sent.mock.calls).toEqual([[{ ...heat(110), ageSec: 21 }], [{ episodeId: 3, positionSec: 5, durationSec: 60, ageSec: 21 }]]);
    expect(list).toEqual([]);
  });

  it('forgets a kept spot once a newer one is saved', async () => {
    await keeper.save(heat(100), () => Promise.reject(away));
    now += 10_000;
    expect(await keeper.save(heat(110), () => Promise.resolve())).toBe(true);
    expect(list).toEqual([]);
  });

  it('keeps it before sending when the page closes', async () => {
    void keeper.save(heat(100), () => new Promise(() => undefined), true);
    expect(list).toMatchObject([{ movieId: 3, positionSec: 100, owner: 'server1:7' }]);
  });

  it('gives a spot only to the server and the person it belongs to', async () => {
    await keeper.save(heat(100), () => Promise.reject(away));
    const send = vi.fn(() => Promise.resolve());
    for (const owner of ['server2:7', 'server1:8', null]) {
      keeper.owner = owner;
      expect(await keeper.flush(send)).toBe(0);
    }
    expect(send).not.toHaveBeenCalled();
    expect(list).toHaveLength(1);
    // Nothing is kept for a server that does not say which one it is (before 0.20.59).
    expect(spotOwner(undefined, 7)).toBeNull();
    expect(spotOwner('server1', null)).toBeNull();
    await keeper.save(heat(100), () => Promise.reject(away));
    expect(list).toHaveLength(1);
  });

  it('stops while the server is still away, and drops what it refuses', async () => {
    await keeper.save(heat(100), () => Promise.reject(away));
    now += 1000;
    await keeper.save({ movieId: 4, positionSec: 9, durationSec: 60 }, () => Promise.reject(away));
    expect(await keeper.flush(() => Promise.reject(away))).toBe(0);
    expect(list).toHaveLength(2);
    // The first film is gone from the library; the second is taken.
    const send = vi.fn().mockRejectedValueOnce({ status: 404 }).mockResolvedValue(undefined);
    expect(await keeper.flush(send)).toBe(1);
    expect(list).toEqual([]);
    expect(await keeper.save(heat(1), () => Promise.reject({ status: 404 }))).toBe(false);
    expect(list).toEqual([]);
  });

  it('stays small and survives a broken store', async () => {
    for (let i = 1; i <= MAX_KEPT + 5; i++) {
      now += 1000;
      await keeper.save({ movieId: i, positionSec: 1, durationSec: 60 }, () => Promise.reject(away));
    }
    expect(list).toHaveLength(MAX_KEPT);
    expect(list.at(-1)!.movieId).toBe(MAX_KEPT + 5);
    expect(readSpots(JSON.stringify(list))).toEqual(list);
    for (const raw of [null, '', 'x{', '{}', '[null, 4, {"owner":"a"}]']) expect(readSpots(raw)).toEqual([]);
  });
});
