import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminItemMenu } from './AdminItemMenu';

afterEach(() => vi.unstubAllGlobals());

function setup(type: 'movie' | 'show', seasons: { seasonNumber: number; name: string }[] = []) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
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
