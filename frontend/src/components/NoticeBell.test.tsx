import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { NoticeBell } from './NoticeBell';
import { noticeHref, type Notice } from '../lib/notices';

vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: { id: 2, role: 'user', username: 'anna' } }) }));

let items: Notice[];
let unread: number;
let calls: string[];
beforeEach(() => {
  calls = [];
  unread = 2;
  items = [
    { id: 2, kind: 'requestAvailable', mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, reason: null, local: { type: 'movie', id: 12 }, createdAt: Date.now(), read: false },
    { id: 1, kind: 'requestDeclined', mediaType: 'tv', tmdbId: 1399, title: 'A Show', posterPath: null, reason: 'Not out yet', local: null, createdAt: Date.now(), read: false },
  ];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url === '/api/notices/read') unread = 0;
    const body = url === '/api/notices' ? { items, unread } : { ok: true };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const setup = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <NoticeBell />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('messages about requests', () => {
  it('shows what came of a request, leads to it, and marks them read when opened', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Messages (2 new)' }));
    const dialog = screen.getByRole('dialog', { name: 'Messages' });
    expect(within(dialog).getByRole('link', { name: /The Matrix is here now/ }).getAttribute('href')).toBe('/movies/12');
    expect(within(dialog).getByRole('link', { name: /Your request for A Show was declined/ }).getAttribute('href')).toBe('/request/tv/1399');
    expect(within(dialog).getByText('Why: Not out yet')).toBeTruthy();
    await vi.waitFor(() => expect(calls).toContain('POST /api/notices/read'));
  });

  it('is not there without any message', async () => {
    items = [];
    unread = 0;
    setup();
    await vi.waitFor(() => expect(calls).toContain('GET /api/notices'));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('leads to the page here, else to the request page', () => {
    expect(noticeHref({ local: { type: 'show', id: 4 }, mediaType: 'tv', tmdbId: 1 })).toBe('/shows/4');
    expect(noticeHref({ local: null, mediaType: 'movie', tmdbId: 9 })).toBe('/request/movie/9');
  });
});
