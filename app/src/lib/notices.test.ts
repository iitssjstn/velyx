import { describe, expect, it } from 'vitest';
import { noticeLines, noticeTarget } from './notices';

describe('messages about requests', () => {
  it('leads to the title here, else to its request screen', () => {
    expect(noticeTarget({ local: { type: 'movie', id: 12 }, mediaType: 'movie', tmdbId: 603 })).toBe('/movie/12');
    expect(noticeTarget({ local: { type: 'show', id: 4 }, mediaType: 'tv', tmdbId: 1399 })).toBe('/show/4');
    expect(noticeTarget({ local: null, mediaType: 'tv', tmdbId: 1399 })).toBe('/request/tv/1399');
  });

  it('says what came of it, and why only for a declined request', () => {
    expect(noticeLines({ kind: 'requestAvailable', title: 'X', reason: 'ignored' })).toEqual({ key: 'notices.available', why: null });
    expect(noticeLines({ kind: 'requestDeclined', title: 'X', reason: 'Not out yet' })).toEqual({ key: 'notices.declined', why: 'Not out yet' });
    expect(noticeLines({ kind: 'requestDeclined', title: 'X', reason: null }).why).toBeNull();
  });
});
