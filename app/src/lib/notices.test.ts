import { describe, expect, it } from 'vitest';
import { noticeLines, noticeTarget, seasonListText } from './notices';

describe('messages about requests', () => {
  it('leads to the title here, else to its request screen', () => {
    expect(noticeTarget({ local: { type: 'movie', id: 12 }, mediaType: 'movie', tmdbId: 603 })).toBe('/movie/12');
    expect(noticeTarget({ local: { type: 'show', id: 4 }, mediaType: 'tv', tmdbId: 1399 })).toBe('/show/4');
    expect(noticeTarget({ local: null, mediaType: 'tv', tmdbId: 1399 })).toBe('/request/tv/1399');
  });

  it('says what came of it, and why only for a declined request', () => {
    expect(noticeLines({ kind: 'requestAvailable', title: 'X', reason: 'ignored' })).toEqual({ key: 'notices.available', seasons: [], why: null });
    expect(noticeLines({ kind: 'requestAvailable', title: 'X', reason: null, seasons: [2] })).toMatchObject({ key: 'notices.availableSeason', seasons: [2] });
    expect(noticeLines({ kind: 'requestAvailable', title: 'X', reason: null, seasons: [2, 3] })).toMatchObject({ key: 'notices.availableSeasons', seasons: [2, 3] });
    expect(seasonListText([2], 'en')).toBe('2');
    expect(seasonListText([1, 2, 3], 'and')).toBe('1, 2 and 3');
    expect(noticeLines({ kind: 'requestDeclined', title: 'X', reason: 'Not out yet' })).toEqual({ key: 'notices.declined', seasons: [], why: 'Not out yet' });
    expect(noticeLines({ kind: 'requestDeclined', title: 'X', reason: null }).why).toBeNull();
  });
});
