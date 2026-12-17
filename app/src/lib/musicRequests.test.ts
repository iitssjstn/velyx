import { describe, expect, it, vi } from 'vitest';
import type { Api } from './api';
import { MESSAGES } from './i18n';
import { createApi } from './api';
import { discoveryApi, discoveryTitle, perWeekChoices, PER_WEEK_CHOICES, notOnServer, albumLine, canAsk, contactOk, markAsked, resultMark, roundLine, lidarrChoices, musicRequestsApi, requestTone, stateKey, stillOpen, type MusicRequest, type MusicRequestResult, type MusicRequestState } from './musicRequests';

const result = (extra: Partial<MusicRequestResult>): MusicRequestResult => ({ mbid: 'm', artistMbid: 'a', title: 'T', artist: 'A', year: null, type: null, cover: null, here: false, requested: null, ...extra });

describe('music requests', () => {
  it('leaves out what is on the server already, for the search at the top of Music', () => {
    const list = [result({ mbid: 'a' }), result({ mbid: 'b', here: true }), result({ mbid: 'c', requested: 'pending' })];
    expect(notOnServer(list).map((r) => r.mbid)).toEqual(['a', 'c']);
  });

  it('asks the server at the same addresses as the website', async () => {
    const api = { get: vi.fn(async () => ({})), post: vi.fn(async () => ({})), del: vi.fn(async () => ({})) } as unknown as Api;
    const r = musicRequestsApi(api);
    await r.status();
    await r.search('a b&c');
    await r.list();
    await r.ask('mbid-1');
    await r.cancel(3);
    await r.approve(4);
    await r.decline(5, '  too big ');
    await r.decline(6, '   ');
    expect((api.get as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual(['/api/music/requests/status', '/api/music/requests/search?q=a%20b%26c', '/api/music/requests']);
    expect((api.post as ReturnType<typeof vi.fn>).mock.calls).toEqual([
      ['/api/music/requests', { mbid: 'mbid-1' }],
      ['/api/admin/music/requests/4/approve'],
      ['/api/admin/music/requests/5/decline', { reason: 'too big' }],
      ['/api/admin/music/requests/6/decline', {}],
    ]);
    expect((api.del as ReturnType<typeof vi.fn>).mock.calls).toEqual([['/api/music/requests/3']]);
  });

  it('offers to ask only for what is not here or asked for (a failed one may be asked again)', () => {
    expect(canAsk(result({}))).toBe(true);
    expect(canAsk(result({ here: true }))).toBe(false);
    expect(canAsk(result({ requested: 'pending' }))).toBe(false);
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
    const r = (state: MusicRequestState) => ({ state }) as MusicRequest;
    expect(stillOpen([r('available'), r('declined')])).toBe(false);
    expect(stillOpen([r('approved')])).toBe(true);
    expect(stillOpen([r('waiting')])).toBe(true);
  });

  it('has a text and a colour for every state', () => {
    for (const state of ['pending', 'approved', 'available', 'declined', 'failed'] as const) {
      expect(MESSAGES.en[stateKey(state)]).toBeTruthy();
      expect(MESSAGES.nl[stateKey(state)]).toBeTruthy();
    }
    expect(requestTone('available')).toBe('ok');
    expect(requestTone('pending')).toBe('muted');
    expect(requestTone('failed')).toBe('warn');
    expect(requestTone('waiting')).toBe('muted');
  });

  it('builds the lines and bodies of the screens', () => {
    expect(albumLine(['Static Bloom', 2021, null, '', 'Album'])).toBe('Static Bloom · 2021 · Album');
    expect(lidarrChoices('http://nas:8686', 1, null, '/music')).toEqual({ url: 'http://nas:8686', qualityProfileId: 1, metadataProfileId: null, rootFolder: '/music' });
  });

  it('accepts the contacts MusicBrainz takes, as the server does', () => {
    expect(contactOk('me@example.org')).toBe(true);
    expect(contactOk('https://example.org')).toBe(true);
    expect(contactOk('me')).toBe(false);
    expect(contactOk('me@example')).toBe(false);
    expect(contactOk('')).toBe(false);
  });
});

describe('new music from ListenBrainz', () => {
  it('keeps a saved weekly limit that is not one of the choices', () => {
    expect(perWeekChoices(10)).toBe(PER_WEEK_CHOICES);
    expect(perWeekChoices(7)).toEqual([3, 5, 7, 10, 20, 30, 50]);
  });

  it('names a suggestion by its album, or the artist without one', () => {
    expect(discoveryTitle({ title: 'Low Tide', artist: 'Mara Vale' })).toBe('Low Tide');
    expect(discoveryTitle({ title: null, artist: 'Mara Vale' })).toBe('Mara Vale');
  });

  it('asks the admin routes of the server', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)} ${init?.body ?? ''}`.trim());
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const lb = discoveryApi(createApi({ baseUrl: 'https://s.example.com', token: 't', userAgent: 'x', fetchImpl }));
    await lb.send(4);
    await lb.dismiss(4);
    await lb.save({ enabled: true, discover: 'suggest', perWeek: 5 });
    expect(calls).toEqual([
      'POST https://s.example.com/api/admin/music/discoveries/4/send {}',
      'POST https://s.example.com/api/admin/music/discoveries/4/dismiss {}',
      'PUT https://s.example.com/api/admin/listenbrainz {"enabled":true,"discover":"suggest","perWeek":5}',
    ]);
  });

  it('describes the last round of new music, in both languages', () => {
    expect(roundLine(undefined)).toBeNull();
    const at = new Date(2026, 11, 17, 14, 5).getTime();
    expect(roundLine({ at, seeds: 4, found: 3, sent: 1, note: null })).toMatchObject({ key: 'musicDiscover.round.done', vars: { found: 3, sent: 1 } });
    for (const note of ['no-seeds', 'full', 'week-limit', 'nothing-new', 'lidarr'] as const) {
      const line = roundLine({ at, seeds: 0, found: 0, sent: 0, note })!;
      expect(line.key).toBe(`musicDiscover.round.${note}`);
      expect(MESSAGES.en[line.key]).toBeTruthy();
      expect(MESSAGES.nl[line.key]).toBeTruthy();
    }
  });
});
