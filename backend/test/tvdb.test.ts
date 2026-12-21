import { describe, expect, it } from 'vitest';
import { tvdbLogin, tvdbSeries } from '../src/services/tvdb.js';

describe('TheTVDB series lookup', () => {
  const title = 'The Trials of Karen Read';
  const hit = { name: title, year: '2026', type: 'series', tvdb_id: '123' };
  const lookup = (rows: unknown[]) => tvdbSeries({ apiKey: 'sample', pin: '1234' }, title, 2026, async (url, init) => {
    if (url.endsWith('/login')) {
      expect(JSON.parse(String(init?.body))).toEqual({ apikey: 'sample', pin: '1234' });
      return Response.json({ data: { token: 'token' } });
    }
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token');
    expect(new URL(url).searchParams.get('query')).toBe(title);
    expect(url).not.toContain('1234');
    return Response.json({ data: rows });
  });

  it('uses the single matching series', async () => {
    expect(await lookup([hit])).toBe(123);
  });
  it('rejects ambiguous results and mismatched records', async () => {
    for (const rows of [[], [hit, { ...hit, tvdb_id: '456' }], [{ ...hit, year: '2025' }], [{ ...hit, type: 'movie' }], [{ ...hit, name: 'Other' }]]) {
      expect(await lookup(rows)).toBeNull();
    }
  });
  it('rejects an invalid login', async () => {
    await expect(tvdbLogin({ apiKey: 'invalid' }, async () => new Response(null, { status: 401 }))).rejects.toThrow('TVDB login failed');
  });
});
