import { describe, expect, it } from 'vitest';
import { canAsk, requestTone, stillOpen, type MusicRequest, type MusicRequestResult } from './musicRequests';

const result = (extra: Partial<MusicRequestResult>): MusicRequestResult => ({ mbid: 'm', artistMbid: 'a', title: 'T', artist: 'A', year: null, type: null, cover: null, here: false, requested: null, ...extra });

describe('music requests', () => {
  it('offers to ask only for what is not here or asked for (a failed one may be asked again)', () => {
    expect(canAsk(result({}))).toBe(true);
    expect(canAsk(result({ here: true }))).toBe(false);
    expect(canAsk(result({ requested: 'pending' }))).toBe(false);
    expect(canAsk(result({ requested: 'approved' }))).toBe(false);
    expect(canAsk(result({ requested: 'failed' }))).toBe(true);
  });

  it('asks the list again only while a request is going somewhere', () => {
    const r = (state: MusicRequest['state']) => ({ state }) as MusicRequest;
    expect(stillOpen([r('available'), r('declined')])).toBe(false);
    expect(stillOpen([r('available'), r('approved')])).toBe(true);
    expect(stillOpen([r('pending')])).toBe(true);
  });

  it('colours a request by how it went', () => {
    expect(requestTone('available')).toBe('ok');
    expect(requestTone('pending')).toBe('wait');
    expect(requestTone('approved')).toBe('wait');
    expect(requestTone('failed')).toBe('bad');
    expect(requestTone('declined')).toBe('bad');
  });
});
