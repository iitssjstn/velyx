import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MusicPage } from './Music';

let role = 'user';
vi.mock('../lib/auth', async (original) => ({ ...(await original<typeof import('../lib/auth')>()), useAuth: () => ({ user: { id: 1, role, username: 'anna' } }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  role = 'user';
});

const MBID = '11111111-1111-4111-8111-111111111111';
const COVER = `/api/music/requests/cover?url=${encodeURIComponent('https://coverartarchive.org/x.jpg')}`;
const result = (extra: Record<string, unknown> = {}) => ({ mbid: MBID, artistMbid: '22222222-2222-4222-8222-222222222222', title: 'Midnight Static', artist: 'Static Bloom', year: 2021, type: 'Album', cover: COVER, here: false, requested: null, ...extra });
const request = (extra: Record<string, unknown> = {}) => ({ id: 7, mbid: MBID, title: 'Midnight Static', artist: 'Static Bloom', year: 2021, cover: COVER, state: 'pending', download: null, declineReason: null, createdAt: 1, ...extra });

function setup({ enabled = true, instant = false, items = [] as unknown[], results = [result()], tracks = 3, path = '/music?tab=requests' } = {}) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const asked = new Set<string>();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url, method, body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url === '/api/music') return json({ enabled: true, albums: 1, artists: 1, tracks, recentlyAdded: [], recentlyPlayed: [] });
    if (url === '/api/music/requests/status') return json({ enabled, instant });
    // The library itself has nothing that matches.
    if (/^\/api\/music\/(albums|artists|tracks)\?/.test(url)) return json({ items: [], total: 0 });
    // Like the server: what was asked for comes back marked as asked.
    if (url.startsWith('/api/music/requests/search')) return json({ results: results.map((r) => (asked.has(r.mbid) ? { ...r, requested: instant ? 'approved' : 'pending' } : r)) });
    if (url === '/api/music/requests' && method === 'GET') return json({ items });
    if (url === '/api/music/requests' && method === 'POST') {
      asked.add((JSON.parse(String(init.body)) as { mbid: string }).mbid);
      return json(request({ state: instant ? 'approved' : 'pending' }), 201);
    }
    if (url.startsWith('/api/admin/music/requests/')) return json(request({ state: url.endsWith('/approve') ? 'approved' : 'declined' }));
    if (method === 'DELETE') return json({ ok: true });
    return json({}, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <MusicPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('Music → Requests', () => {
  it('finds an album through Lidarr and asks for it', async () => {
    const calls = setup();
    expect(await screen.findByRole('tab', { name: 'Requests' })).toBeTruthy();
    expect(screen.getByText('An administrator approves requests; then Lidarr fetches them.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Search albums or artists to ask for'), 'static');
    const row = (await screen.findByText('Midnight Static')).closest('li')!;
    expect(within(row).getByText('Static Bloom · 2021 · Album')).toBeTruthy();
    expect(row.querySelector('img')!.getAttribute('src')).toBe(COVER);
    await userEvent.click(within(row).getByRole('button', { name: 'Request: Midnight Static' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toEqual({ url: '/api/music/requests', method: 'POST', body: { mbid: MBID } }));
    expect(calls.some((c) => c.url === '/api/music/requests/search?q=static')).toBe(true);
  });

  it('says what is here or asked for already, and lists own requests with how far Lidarr is', async () => {
    setup({
      results: [result({ here: true }), result({ mbid: '33333333-3333-4333-8333-333333333333', title: 'Waiting Room', requested: 'pending' })],
      items: [request({ state: 'approved', download: { fraction: 0.75, size: 100, sizeLeft: 25, eta: null, status: 'downloading', items: 1 } }), request({ id: 8, title: 'No Thanks', state: 'declined', declineReason: 'Not on this server' })],
    });
    expect(await screen.findByText('Your requests')).toBeTruthy();
    expect(await screen.findByText('Lidarr is fetching it')).toBeTruthy();
    expect(screen.getByText('Reason: Not on this server')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Search albums or artists to ask for'), 'static');
    expect(await screen.findByText('In your library')).toBeTruthy();
    expect(screen.getByText('Waiting for approval')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Request:/ })).toBeNull();
  });

  it('turns the button into the state right after asking, and shows what Lidarr has already', async () => {
    setup({ results: [result(), result({ mbid: '44444444-4444-4444-8444-444444444444', title: 'In There', lidarr: 'available' })] });
    expect(await screen.findByRole('tab', { name: 'Requests' })).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Search albums or artists to ask for'), 'static');
    const row = (await screen.findByText('Midnight Static')).closest('li')!;
    expect(within((await screen.findByText('In There')).closest('li')!).getByText('In Lidarr')).toBeTruthy();
    await userEvent.click(within(row).getByRole('button', { name: 'Request: Midnight Static' }));
    expect(await within(row).findByText('Waiting for approval')).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /^Request:/ })).toBeNull();
  });

  it('asks the search again after a refused request, so an old button does not stay', async () => {
    const calls = setup();
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const plain = fetchMock.getMockImplementation()! as (url: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) =>
      url === '/api/music/requests' && init.method === 'POST' ? new Response(JSON.stringify({ error: 'This is already requested.' }), { status: 409 }) : plain(url, init),
    );
    expect(await screen.findByRole('tab', { name: 'Requests' })).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Search albums or artists to ask for'), 'static');
    const row = (await screen.findByText('Midnight Static')).closest('li')!;
    const before = calls.filter((c) => c.url.startsWith('/api/music/requests/search')).length;
    await userEvent.click(within(row).getByRole('button', { name: 'Request: Midnight Static' }));
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith('/api/music/requests/search')).length).toBeGreaterThan(before));
  });

  it('lets an administrator approve, or decline with a reason', async () => {
    role = 'admin';
    const calls = setup({ items: [request({ user: 'bob' })] });
    expect(await screen.findByText('All requests')).toBeTruthy();
    expect(await screen.findByText('Static Bloom · 2021 · by bob')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Approve: Midnight Static' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/music/requests/7/approve')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Decline: Midnight Static' }));
    await userEvent.type(screen.getByLabelText('Reason (optional, the requester sees it)'), 'Too big');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(calls.find((c) => c.url === '/api/admin/music/requests/7/decline')?.body).toEqual({ reason: 'Too big' }));
  });

  it('has no Requests tab without Lidarr, and shows the overview instead', async () => {
    const calls = setup({ enabled: false });
    expect(await screen.findByRole('tab', { name: 'Albums' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Requests' })).toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/music/requests/search') || c.url === '/api/music/requests')).toBe(false);
  });

  it('can ask for music while the music library is still empty', async () => {
    setup({ tracks: 0 });
    expect(await screen.findByLabelText('Search albums or artists to ask for')).toBeTruthy();
  });

  it('the search at the top also finds albums that are not on the server, and asks for them there', async () => {
    const calls = setup({ path: '/music?q=static', results: [result(), result({ mbid: '33333333-3333-4333-8333-333333333333', title: 'Already Here', here: true })] });
    expect(await screen.findByText('Nothing in your library')).toBeTruthy();
    const section = (await screen.findByRole('heading', { name: 'Not on the server yet' })).closest('section') as HTMLElement;
    const row = (await within(section).findByText('Midnight Static')).closest('li') as HTMLElement;
    // What is on the server already is left out here (the library results show it).
    expect(within(section).queryByText('Already Here')).toBeNull();
    expect(calls.some((c) => c.url === '/api/music/requests/search?q=static')).toBe(true);
    await userEvent.click(within(row).getByRole('button', { name: 'Request: Midnight Static' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/music/requests' && c.method === 'POST')).toBe(true));
    expect(await within(row).findByText('Waiting for approval')).toBeTruthy();
  });

  it('without Lidarr the search stays in the library and asks Lidarr nothing', async () => {
    const calls = setup({ enabled: false, path: '/music?q=static' });
    expect(await screen.findByText('Nothing found')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Not on the server yet' })).toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/music/requests/search'))).toBe(false);
  });
});
