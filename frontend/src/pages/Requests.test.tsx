import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { RequestsPage } from './Requests';
import { RequestPage } from './RequestDetail';
import { SeerrSettings } from './admin/SeerrSettings';
import { toast } from '../components/Toast';

let role: 'admin' | 'user' = 'user';
vi.mock('../lib/auth', async (original) => ({ ...(await original<typeof import('../lib/auth')>()), useAuth: () => ({ user: { id: 1, role, username: 'anna' } }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  role = 'user';
});

function setup(ui: React.ReactNode, answer: (method: string, url: string, body: unknown) => unknown) {
  const calls: Array<{ call: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ call: `${method} ${url}`, body });
    const r = answer(method, url, body);
    return new Response(JSON.stringify(r ?? {}), { status: 200 });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Routes><Route path="/" element={ui} /><Route path="/request/:type/:id" element={<RequestPage />} /></Routes></MemoryRouter></QueryClientProvider>);
  return calls;
}

const matrix = { mediaType: 'movie', tmdbId: 603, title: 'The Matrix', year: 1999, overview: 'A hacker learns…', posterPath: '/matrix.jpg', state: null, inLibrary: false };
const show = { mediaType: 'tv', tmdbId: 1399, title: 'A Show', year: 2011, overview: 'Families fight…', posterPath: null, state: 'processing', inLibrary: false };

describe('requests through Seerr', () => {
  it('searches, shows what is in the library already, and requests chosen seasons', async () => {
    const calls = setup(<RequestsPage />, (method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/seerr/requests' && method === 'GET') return [{ id: 1, mediaType: 'movie', tmdbId: 1, title: 'Old Request', posterPath: null, state: 'declined', createdAt: 0, declineReason: 'Not out yet' }];
      if (url.startsWith('/api/seerr/search')) return { results: [matrix, show, { ...matrix, tmdbId: 550, title: 'Already Here', inLibrary: true }] };
      if (url === '/api/seerr/tv/1399') return { ...show, state: null, genres: ['Drama'], runtime: null, seasons: [{ seasonNumber: 1, episodeCount: 10, name: null, state: null }, { seasonNumber: 2, episodeCount: 8, name: null, state: null }], backdropPath: null, tagline: null, rating: null, releaseDate: null, cast: [] };
      if (url === '/api/seerr/requests' && method === 'POST') return { id: 2, title: 'A Show', state: 'requested' };
      return {};
    });
    expect((await screen.findAllByText('Old Request')).length).toBeGreaterThan(0);
    expect(screen.getByText('Why: Not out yet')).toBeTruthy();
    expect(screen.getByText('Declined')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Search movies and shows'), 'show');
    await userEvent.click(screen.getByRole('button', { name: 'Search movies and shows' }));
    expect(await screen.findByText('The Matrix')).toBeTruthy();
    expect(screen.getByText('Being added')).toBeTruthy();
    expect(screen.getByTitle('In the library')).toBeTruthy();

    // Its own page, with the seasons to choose from.
    await userEvent.click(screen.getByRole('button', { name: /A Show/ }));
    expect(await screen.findByRole('heading', { name: 'A Show' })).toBeTruthy();
    expect(await screen.findByText('Season 2 · 8 episodes')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Request' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Season 2 · 8 episodes'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request 1 season(s)' }));
    await vi.waitFor(() => expect(calls.find((c) => c.call === 'POST /api/seerr/requests')?.body).toEqual({ mediaType: 'tv', tmdbId: 1399, seasons: [2] }));
  });

  it('says when Seerr is not set up', async () => {
    setup(<RequestsPage />, (_m, url) => (url === '/api/seerr' ? { enabled: false } : {}));
    expect(await screen.findByText('Not connected.')).toBeTruthy();
  });

  it('lets an administrator connect Seerr without ever showing the key again', async () => {
    const calls = setup(<SeerrSettings />, (method) => (method === 'PUT' ? { url: 'http://seerr.local:5055', hasKey: true, version: '3.0.0' } : { url: '', hasKey: false }));
    expect(await screen.findByText('Not connected.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Seerr address'), 'http://seerr.local:5055');
    await userEvent.type(screen.getByLabelText('API key (Seerr: Settings → General)'), 'seerr-api-key-123456');
    await userEvent.click(screen.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText('Connected to Seerr 3.0.0 (http://seerr.local:5055).')).toBeTruthy();
    expect(calls.find((c) => c.call === 'PUT /api/admin/seerr')?.body).toEqual({ url: 'http://seerr.local:5055', apiKey: 'seerr-api-key-123456' });
    expect((screen.getByLabelText('API key (Seerr: Settings → General)') as HTMLInputElement).value).toBe('');
  });

  it('lets an administrator cancel anyone’s request, after asking', async () => {
    role = 'admin';
    const calls = setup(<RequestsPage />, (method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/seerr/requests') return [];
      if (url === '/api/admin/seerr/requests') return [{ id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'approved', createdAt: 0, user: 'bram' }];
      if (method === 'DELETE') return { ok: true, inSeerr: true };
      return {};
    });
    expect(await screen.findByText('All requests')).toBeTruthy();
    expect(screen.getByText(/bram/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the request for The Matrix' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/(by bram)/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel request' }));
    expect(calls.some((c) => c.call === 'DELETE /api/admin/seerr/requests/7')).toBe(true);
  });

  it('warns when a request is cancelled but Radarr/Sonarr could not stop the download', async () => {
    role = 'admin';
    const failure = vi.spyOn(toast, 'error').mockImplementation(() => undefined);
    setup(<RequestsPage />, (method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/seerr/requests') return [];
      if (url === '/api/admin/seerr/requests') return [{ id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'approved', createdAt: 0, user: 'bram' }];
      if (method === 'DELETE') return { ok: true, inSeerr: false, downloads: 0, stopFailed: true };
      return {};
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel the request for The Matrix' }));
    expect(within(screen.getByRole('dialog')).getByText(/stop downloading it/)).toBeTruthy();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel request' }));
    await vi.waitFor(() => expect(failure).toHaveBeenCalledWith(expect.stringMatching(/the download of The Matrix may still be running/)));
    failure.mockRestore();
  });

  it('shows an administrator one list, with their own requests in it and every title opening its page', async () => {
    role = 'admin';
    const calls = setup(<RequestsPage />, (_method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/seerr/requests') return [{ id: 8, mediaType: 'tv', tmdbId: 1399, title: 'A Show', posterPath: null, state: 'requested', createdAt: 0 }];
      if (url === '/api/admin/seerr/requests') return [
        { id: 8, mediaType: 'tv', tmdbId: 1399, title: 'A Show', posterPath: null, state: 'requested', createdAt: 0, user: 'anna' },
        { id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'approved', createdAt: 0, user: 'bram' },
      ];
      return {};
    });
    expect(await screen.findByText('All requests')).toBeTruthy();
    expect(screen.queryByText('Your requests')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'A Show' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'A Show' }).getAttribute('href')).toBe('/request/tv/1399');
    expect(screen.getByRole('link', { name: 'The Matrix' }).getAttribute('href')).toBe('/request/movie/603');
    expect(calls.some((c) => c.call === 'GET /api/seerr/requests')).toBe(false);
  });

  it('lets an administrator approve or decline a request that waits for approval', async () => {
    role = 'admin';
    const calls = setup(<RequestsPage />, (_method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/admin/seerr/requests') return [
        { id: 8, mediaType: 'tv', tmdbId: 1399, title: 'A Show', posterPath: null, state: 'requested', createdAt: 0, user: 'anna' },
        { id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'approved', createdAt: 0, user: 'bram' },
      ];
      return {};
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve the request for A Show' }));
    expect(calls.some((c) => c.call === 'POST /api/admin/seerr/requests/8/approve')).toBe(true);
    // Declining asks first, and may say why; whoever asked is told.
    await userEvent.click(screen.getByRole('button', { name: 'Decline the request for A Show' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline “A Show”?' });
    expect(calls.some((c) => c.call === 'POST /api/admin/seerr/requests/8/decline')).toBe(false);
    await userEvent.type(within(dialog).getByLabelText('Why (optional)'), 'Not out yet');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await vi.waitFor(() => expect(calls.find((c) => c.call === 'POST /api/admin/seerr/requests/8/decline')?.body).toEqual({ reason: 'Not out yet' }));
    // Only for what waits: an approved request can only be cancelled.
    expect(screen.queryByRole('button', { name: 'Approve the request for The Matrix' })).toBeNull();
  });

  it('lets an administrator approve one of Vidalune\'s requests with another quality profile or folder', async () => {
    role = 'admin';
    const calls = setup(<RequestsPage />, (_method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/admin/seerr/requests') return [
        { id: 9, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'requested', createdAt: 0, user: 'anna', via: 'vidalune' },
        { id: 10, mediaType: 'movie', tmdbId: 604, title: 'Through Seerr', posterPath: null, state: 'requested', createdAt: 0, user: 'anna', via: 'seerr' },
      ];
      if (url === '/api/admin/requests') return { radarr: { qualityProfileId: 4, rootFolder: '/movies' }, sonarr: { qualityProfileId: 6, rootFolder: '/tv' } };
      if (url === '/api/admin/requests/radarr/options') return { profiles: [{ id: 4, name: 'HD-1080p' }, { id: 6, name: 'Ultra-HD' }], folders: [{ path: '/movies' }, { path: '/movies-4k' }] };
      return {};
    });
    // Not for a request that goes through Seerr.
    await screen.findByRole('button', { name: 'Approve the request for Through Seerr' });
    expect(screen.queryByRole('button', { name: 'Approve Through Seerr with another quality profile or folder' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Approve The Matrix with another quality profile or folder' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve “The Matrix”' });
    // Starts on the usual ones.
    const profile = (await within(dialog).findByLabelText('Quality profile')) as HTMLSelectElement;
    await vi.waitFor(() => expect(profile.value).toBe('4'));
    await userEvent.selectOptions(profile, 'Ultra-HD');
    await userEvent.selectOptions(within(dialog).getByLabelText('Folder'), '/movies-4k');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(calls.find((c) => c.call === 'POST /api/admin/seerr/requests/9/approve')?.body).toEqual({ qualityProfileId: 6, rootFolder: '/movies-4k' }));
  });

  it('shows how far fetching a request is, in your list and on its page', async () => {
    const eta = Date.now() + 25 * 60_000 + 20_000;
    setup(<RequestsPage />, (_method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/seerr/requests') return [
        { id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'processing', download: { fraction: 0.426, size: 1000, sizeLeft: 574, eta, status: 'downloading', items: 1 }, createdAt: 0 },
        { id: 8, mediaType: 'tv', tmdbId: 1399, title: 'A Show', posterPath: null, state: 'approved', download: { fraction: 0, size: 0, sizeLeft: 0, eta: null, status: 'queued', items: 3 }, createdAt: 0 },
        { id: 9, mediaType: 'movie', tmdbId: 550, title: 'Already Here', posterPath: null, state: 'available', download: null, createdAt: 0 },
      ];
      if (url === '/api/seerr/movie/603') return { ...matrix, state: 'processing', genres: [], runtime: null, seasons: [], backdropPath: null, tagline: null, rating: null, releaseDate: null, cast: [], download: { fraction: 0.5, size: 10, sizeLeft: 5, eta: null, status: 'paused', items: 1 } };
      if (url.includes('/recommendations')) return { results: [] };
      return {};
    });
    const bar = await screen.findByRole('progressbar', { name: 'Fetching The Matrix' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(screen.getByText('Fetching 42% · ~25m left')).toBeTruthy();
    expect(screen.getByText('Waiting to be fetched · 3 files')).toBeTruthy();
    expect(screen.queryByRole('progressbar', { name: 'Fetching Already Here' })).toBeNull();

    await userEvent.click(screen.getByRole('link', { name: 'The Matrix' }));
    expect((await screen.findByRole('progressbar', { name: 'Fetching The Matrix' })).getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByText('Fetching paused')).toBeTruthy();
  });

  it('shows an administrator how far fetching is in the list of everyone’s requests', async () => {
    role = 'admin';
    setup(<RequestsPage />, (_method, url) => {
      if (url === '/api/seerr') return { enabled: true };
      if (url === '/api/admin/seerr/requests') return [{ id: 7, mediaType: 'movie', tmdbId: 603, title: 'The Matrix', posterPath: null, state: 'processing', download: { fraction: 0.8, size: 10, sizeLeft: 2, eta: null, status: 'warning', items: 1 }, createdAt: 0, user: 'bram' }];
      return {};
    });
    expect((await screen.findByRole('progressbar', { name: 'Fetching The Matrix' })).getAttribute('aria-valuenow')).toBe('80');
    expect(screen.getByText('Problem while fetching (80%)')).toBeTruthy();
  });

  it('shows no one else’s requests to others', async () => {
    const calls = setup(<RequestsPage />, (_method, url) => (url === '/api/seerr' ? { enabled: true } : []));
    expect(await screen.findByText('Your requests')).toBeTruthy();
    expect(screen.queryByText('All requests')).toBeNull();
    expect(calls.some((c) => c.call.includes('/api/admin/'))).toBe(false);
  });
});
