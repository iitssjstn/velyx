import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth';
import { api } from './api';
import { connection } from './connection';
import { spots } from './progress';

let me: () => Response;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/auth/me' ? me() : new Response(JSON.stringify({ id: 'server1', name: 'Thuis', version: '0.20.59', setupRequired: false }), { status: 200 }))));
});
afterEach(() => {
  cleanup();
  connection.report(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const away = () => new Response('{"error":"away","relay":"offline"}', { status: 502 });
const anna = () => new Response(JSON.stringify({ user: { id: 7, username: 'anna', role: 'user', language: 'en' }, profile: null }), { status: 200 });

function Who() {
  const { user, loading } = useAuth();
  return <p>{loading ? 'loading' : (user?.username ?? 'signed out')}</p>;
}
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <Who />
      </AuthProvider>
    </QueryClientProvider>,
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('who is signed in', () => {
  it('waits for a server that is away for a moment instead of showing the sign-in page', async () => {
    me = away;
    open();
    await wait(1500);
    expect(screen.getByText('loading')).toBeTruthy();
    me = anna;
    await wait(5000);
    expect(screen.getByText('anna')).toBeTruthy();
    // Kept progress belongs to this server and this person.
    expect(spots.owner).toBe('server1:7');
  });

  it('stays signed in when the server falls away while watching', async () => {
    me = anna;
    open();
    await wait(50);
    vi.stubGlobal('fetch', vi.fn(async () => away()));
    await api.get('/api/music/remote').catch(() => undefined);
    await wait(50);
    expect(screen.getByText('anna')).toBeTruthy();
  });

  it('is signed out when the server says so', async () => {
    me = () => new Response('{"error":"Sign in."}', { status: 401 });
    open();
    await wait(50);
    expect(screen.getByText('signed out')).toBeTruthy();
    expect(spots.owner).toBeNull();
  });
});
