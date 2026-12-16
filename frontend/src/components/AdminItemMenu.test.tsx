import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminItemMenu } from './AdminItemMenu';

afterEach(() => vi.unstubAllGlobals());

function setup(type: 'movie' | 'show', seasons: { seasonNumber: number; name: string }[] = [], arrUrl: string | null = null) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    // The link to Sonarr/Radarr is asked whenever the menu opens; the tests below count the rest.
    if (url.startsWith('/api/admin/arr/link/')) {
      return new Response(JSON.stringify({ service: type === 'show' ? 'sonarr' : 'radarr', url: arrUrl }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
    const body = url.startsWith('/api/shows/5/seasons/2')
      ? { id: 9, seasonNumber: 2, name: 'Season 2', overview: null, posterPath: null, episodes: [
          { id: 31, seasonNumber: 2, episodeNumber: 1, title: 'Pilot', fileId: 70 },
          { id: 32, seasonNumber: 2, episodeNumber: 2, title: 'Gone', fileId: null },
        ] }
      : { deleted: 1, failed: [], via: null };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/title']}>
        <Routes>
          <Route path="/title" element={<AdminItemMenu type={type} id={5} title="Heat" seasons={seasons} query="Heat" year={1995} collections={[]} />} />
          <Route path="/movies" element={<p>Movies page</p>} />
          <Route path="/shows" element={<p>Shows page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('AdminItemMenu: delete', () => {
  it('asks first, then deletes the movie and leaves its page', async () => {
    const calls = setup('movie');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Delete…' }));
    expect(calls).toEqual([]);
    expect(screen.getByText('Delete “Heat”?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Movies page')).toBeTruthy();
    expect(calls).toEqual([{ url: '/api/admin/titles/delete', method: 'POST', body: '{"type":"movie","id":5,"confirm":true}' }]);
  });

  it('deletes one season of a show and stays on its page', async () => {
    const calls = setup('show', [{ seasonNumber: 1, name: 'Season 1' }, { seasonNumber: 2, name: 'Season 2' }]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Delete…' }));
    await user.selectOptions(screen.getByLabelText('What to delete'), '2');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')!.body).toBe('{"type":"show","id":5,"season":2,"confirm":true}');
    expect(screen.queryByText('Shows page')).toBeNull();
  });

  it('deletes one episode of a season and stays on the page', async () => {
    const calls = setup('show', [{ seasonNumber: 1, name: 'Season 1' }, { seasonNumber: 2, name: 'Season 2' }]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Delete…' }));
    await user.selectOptions(screen.getByLabelText('What to delete'), '2');
    const pick = await screen.findByLabelText('Episode');
    // Only episodes with a file can be deleted.
    expect(screen.queryByRole('option', { name: /S02E02/ })).toBeNull();
    await user.selectOptions(pick, '31');
    expect(screen.getByText(/The rest of the season stays/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')!.body).toBe('{"type":"show","id":5,"episode":31,"confirm":true}');
    expect(screen.queryByText('Shows page')).toBeNull();
  });
});

describe('AdminItemMenu: its page in Sonarr or Radarr', () => {
  it('links a show to its page in Sonarr, in a new tab', async () => {
    setup('show', [], 'http://nas:8989/series/reacher');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const link = await screen.findByRole('link', { name: 'Open in Sonarr' });
    expect(link.getAttribute('href')).toBe('http://nas:8989/series/reacher');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('links a movie to Radarr', async () => {
    setup('movie', [], 'http://nas:7878/movie/heat-949');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect((await screen.findByRole('link', { name: 'Open in Radarr' })).getAttribute('href')).toBe('http://nas:7878/movie/heat-949');
  });

  it('shows no link when Sonarr is not connected or does not have the show', async () => {
    setup('show');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await screen.findByRole('button', { name: 'Delete…' });
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).startsWith('/api/admin/arr/link/show/5'))).toBe(true));
    expect(screen.queryByRole('link', { name: 'Open in Sonarr' })).toBeNull();
  });
});
