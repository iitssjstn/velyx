import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, askAgain, onUnauthorized } from './api';
import { connection, isUnreachable, retryPause, UNREACHABLE_TRIES } from './connection';

afterEach(() => {
  vi.unstubAllGlobals();
  onUnauthorized(null);
  connection.report(true);
});

const answers = (status: number, body: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
const failure = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as ApiError;

describe('a server that is away for a moment', () => {
  it('is told apart from an error the server itself gives', () => {
    expect(isUnreachable(0, null)).toBe(true);
    // A proxy's own page, and the relay without the server's tunnel.
    expect(isUnreachable(502, null)).toBe(true);
    expect(isUnreachable(502, { error: 'x', relay: 'offline' })).toBe(true);
    expect(isUnreachable(503, { error: 'x', relay: 'busy' })).toBe(true);
    // Vidalune's own answers: Sonarr does not answer, too many conversions, relay turned off.
    expect(isUnreachable(502, { error: 'Sonarr did not answer.' })).toBe(false);
    expect(isUnreachable(502, { error: 'x', relay: 'off' })).toBe(false);
    expect(isUnreachable(500, null)).toBe(false);
    expect(isUnreachable(401, null)).toBe(false);
  });

  it('is asked again for a while, other errors as before', async () => {
    answers(502, '<html>502 Bad Gateway</html>');
    const away = await failure(api.get('/api/movies'));
    expect(away).toMatchObject({ status: 502, unreachable: true, message: 'Could not reach the Vidalune server. Check your connection.' });
    expect(askAgain(UNREACHABLE_TRIES - 1, away)).toBe(true);
    expect(askAgain(UNREACHABLE_TRIES, away)).toBe(false);
    expect([0, 1, 2, 7].map(retryPause)).toEqual([1000, 2000, 3000, 3000]);
    expect(askAgain(0, new ApiError('gone', 404))).toBe(false);
    expect(askAgain(1, new ApiError('oops', 500))).toBe(true);
    expect(askAgain(2, new ApiError('oops', 500))).toBe(false);
  });

  it('is noticed, and noticed when it is back', async () => {
    const heard: boolean[] = [];
    const stop = connection.subscribe(() => heard.push(connection.isLost()));
    answers(502, '{"error":"away","relay":"offline"}');
    await failure(api.get('/api/movies'));
    await failure(api.get('/api/movies'));
    answers(404, '{"error":"Not found."}');
    await failure(api.get('/api/movies/9'));
    stop();
    expect(heard).toEqual([true, false]);
  });

  it('never signs anyone out', async () => {
    const out = vi.fn();
    onUnauthorized(out);
    answers(502, '{"error":"away","relay":"offline"}');
    await failure(api.get('/api/auth/me'));
    expect(out).not.toHaveBeenCalled();
    answers(401, '{"error":"Sign in."}');
    await failure(api.get('/api/auth/me'));
    expect(out).toHaveBeenCalledOnce();
  });
});
