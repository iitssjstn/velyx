import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ConnectionNotice } from './ConnectionNotice';
import { api } from '../lib/api';
import { connection } from '../lib/connection';
import { spots } from '../lib/progress';

let away: boolean;
let calls: string[];
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  away = false;
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url} ${typeof init?.body === 'string' ? init.body : ''}`.trim());
    if (away) return new Response('<html>502 Bad Gateway</html>', { status: 502 });
    return new Response(JSON.stringify({ title: 'Heat' }), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  spots.owner = null;
  connection.report(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Film() {
  const q = useQuery({ queryKey: ['film'], queryFn: () => api.get<{ title: string }>('/api/movies/1') });
  return <p>{q.data?.title ?? (q.isError ? 'failed' : 'loading')}</p>;
}
const open = (path = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <ConnectionNotice />
        <Film />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('the notice while the server is away', () => {
  it('shows after a moment, goes by itself, loads what failed and sends kept progress', async () => {
    away = true;
    spots.owner = 'server1:7';
    localStorage.setItem('vidalune.progress-kept', JSON.stringify([{ owner: 'server1:7', at: Date.now(), movieId: 1, positionSec: 40, durationSec: 100 }]));
    open();
    await wait(500);
    expect(screen.getByText('failed')).toBeTruthy();
    // A short gap is not worth a notice.
    expect(screen.queryByRole('status')).toBeNull();
    await wait(2000);
    expect(screen.getByRole('status').textContent).toContain('Connection lost for a moment');

    away = false;
    await wait(2500);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Heat')).toBeTruthy();
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([expect.stringMatching(/^POST \/api\/progress .*"positionSec":40.*"ageSec":\d+/)]);
    expect(localStorage.getItem('vidalune.progress-kept')).toBeNull();
    // It stops asking.
    const asked = calls.length;
    await wait(10_000);
    expect(calls).toHaveLength(asked);
  });

  it('stays out of the player, where the film plays on', async () => {
    away = true;
    open('/play/movie/1');
    await wait(5000);
    expect(connection.isLost()).toBe(true);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
