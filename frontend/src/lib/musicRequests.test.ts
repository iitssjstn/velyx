import { describe, expect, it } from 'vitest';
import { notOnServer, canAsk, markAsked, requestTone, resultMark, roundLine, stillOpen, type MusicRequest, type MusicRequestResult } from './musicRequests';

const result = (extra: Partial<MusicRequestResult>): MusicRequestResult => ({ mbid: 'm', artistMbid: 'a', title: 'T', artist: 'A', year: null, type: null, cover: null, here: false, requested: null, ...extra });

describe('music requests', () => {
  it('leaves out what is on the server already, for the search at the top of Music', () => {
    const list = [result({ mbid: 'a' }), result({ mbid: 'b', here: true }), result({ mbid: 'c', requested: 'pending' })];
    expect(notOnServer(list).map((r) => r.mbid)).toEqual(['a', 'c']);
  });

  it('offers to ask only for what is not here or asked for (a failed one may be asked again)', () => {
    expect(canAsk(result({}))).toBe(true);
    expect(canAsk(result({ here: true }))).toBe(false);
    expect(canAsk(result({ requested: 'pending' }))).toBe(false);
    expect(canAsk(result({ requested: 'approved' }))).toBe(false);
    expect(canAsk(result({ requested: 'failed' }))).toBe(true);
  });

  it('puts what Lidarr has or what was asked for in place of the button, and marks a result as asked at once', () => {
    expect(resultMark(result({}))).toBeNull();
    expect(resultMark(result({ here: true, requested: 'pending' }))).toEqual({ kind: 'here' });
    expect(resultMark(result({ requested: 'approved', lidarr: 'fetching' }))).toEqual({ kind: 'request', state: 'approved' });
    expect(resultMark(result({ lidarr: 'wanted' }))).toEqual({ kind: 'lidarr', has: 'wanted' });
    expect(resultMark(result({ requested: 'failed', lidarr: 'available' }))).toEqual({ kind: 'lidarr', has: 'available' });
    expect(canAsk(result({ lidarr: 'fetching' }))).toBe(false);
    const marked = markAsked([result({ mbid: 'a' }), result({ mbid: 'b' })], 'b', 'pending');
    expect(marked.map((r) => r.requested)).toEqual([null, 'pending']);
  });

  it('asks the list again only while a request is going somewhere', () => {
    const r = (state: MusicRequest['state']) => ({ state }) as MusicRequest;
    expect(stillOpen([r('available'), r('declined')])).toBe(false);
    expect(stillOpen([r('available'), r('approved')])).toBe(true);
    expect(stillOpen([r('pending')])).toBe(true);
    // Waiting until Lidarr knows the album: Vidalune sends it again, so the list keeps asking.
    expect(stillOpen([r('waiting')])).toBe(true);
  });

  it('colours a request by how it went', () => {
    expect(requestTone('available')).toBe('ok');
    expect(requestTone('pending')).toBe('wait');
    expect(requestTone('approved')).toBe('wait');
    expect(requestTone('failed')).toBe('bad');
    expect(requestTone('waiting')).toBe('wait');
    expect(requestTone('declined')).toBe('bad');
  });

  it('describes the last round of new music', () => {
    expect(roundLine(null)).toBeNull();
    const at = new Date(2026, 11, 17, 14, 5).getTime();
    expect(roundLine({ at, seeds: 4, found: 3, sent: 1, note: null })).toMatchObject({ key: 'musicConnections.round.done', vars: { found: 3, sent: 1 } });
    expect(roundLine({ at, seeds: 0, found: 0, sent: 0, note: 'no-seeds' })?.key).toBe('musicConnections.round.no-seeds');
    expect(roundLine({ at, seeds: 4, found: 0, sent: 0, note: 'week-limit' })?.key).toBe('musicConnections.round.week-limit');
  });
});
