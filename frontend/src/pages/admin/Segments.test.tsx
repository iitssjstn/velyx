import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { SegmentsPage, type SegmentOverview } from './Segments';

afterEach(() => vi.unstubAllGlobals());

const overview: SegmentOverview = {
  status: { enabled: true, state: 'waiting', waitingFor: 'playback', running: null, queuedSeasons: 1, counts: { episodes: 20, analyzed: 17, intros: 15, credits: 16, pending: 2, errors: 1, manual: 1, lowConfidence: 2, reports: 1 } },
  shows: [{ id: 3, title: 'Severance', episodes: 20, analyzed: 17, intros: 15, credits: 16, errors: 1, manual: 1, low: 2 }],
  errors: [{ episodeId: 44, error: 'Invalid data found when processing input', detectedAt: Date.now() - 60_000, showId: 3, showTitle: 'Severance', seasonNumber: 2, episodeNumber: 4 }],
};

const show = {
  show: { id: 3, title: 'Severance' },
  seasons: [
    {
      seasonNumber: 1,
      episodes: [
        { id: 10, episodeNumber: 1, title: 'Good News About Hell', duration: 3420, eligible: true, segments: { status: 'analyzed', error: null, intro: { start: 212, end: 272, confidence: 'high' }, credits: { start: 3300, end: 3420, confidence: 'medium' }, postCredits: null, manual: false, detectedAt: 1 }, reports: [{ id: 77, kind: 'intro', problem: 'ends-late', position: 275, createdAt: Date.now() - 120_000, user: 'Sam' }] },
        { id: 11, episodeNumber: 2, title: 'Half Loop', duration: 3300, eligible: true, segments: { status: 'analyzed', error: null, intro: { start: 30, end: 90, confidence: null }, credits: null, postCredits: { start: 3250, end: 3300, confidence: null }, manual: true, detectedAt: 1 } },
        { id: 12, episodeNumber: 3, title: 'In Perpetuity', duration: 3000, eligible: true, segments: null },
        { id: 13, episodeNumber: 4, title: 'The You You Are', duration: 3100, eligible: true, segments: { status: 'analyzed', error: null, intro: { start: 40, end: 100, confidence: 'high', source: 'shared' }, credits: { start: 3000, end: 3100, confidence: 'high', source: 'audio' }, postCredits: null, manual: false, detectedAt: 1, shareState: 'verified' } },
        { id: 14, episodeNumber: 5, title: 'The Grim Barbarity', duration: 3100, eligible: true, segments: { status: 'analyzed', error: null, intro: { start: 40, end: 100, confidence: 'high', source: 'audio' }, credits: null, postCredits: null, manual: false, detectedAt: 1, shareState: 'pending' } },
        { id: 15, episodeNumber: 6, title: 'Hide and Seek', duration: 3100, eligible: true, segments: { status: 'analyzed', error: null, intro: { start: 45, end: 105, confidence: 'high', source: 'central' }, credits: null, postCredits: null, manual: false, detectedAt: 1 } },
      ],
    },
  ],
};

const movies = [
  { id: 5, title: 'Interstellar', year: 2014, duration: 10140, segments: { status: 'analyzed', error: null, credits: { start: 9800, end: 10140, confidence: 'high', source: 'video' }, postCredits: null, manual: false } },
  { id: 6, title: 'Arrival', year: 2016, duration: 6960, segments: { status: 'analyzed', error: null, credits: { start: 6700, end: 6960, confidence: 'high', source: 'manual' }, postCredits: null, manual: true } },
  { id: 7, title: 'Dune', year: 2021, duration: 9300, segments: null },
];

function setup(initial = '/admin/intros', data: SegmentOverview = overview) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === '/api/admin/segments') return new Response(JSON.stringify(data), { status: 200 });
      if (url === '/api/admin/segments/shows/3') return new Response(JSON.stringify(show), { status: 200 });
      if (url === '/api/admin/segments/movies') return new Response(JSON.stringify({ movies }), { status: 200 });
      if (url === '/api/admin/segments/analyze') return new Response(JSON.stringify({ queued: 3 }), { status: 200 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <SegmentsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

describe('Intros & credits admin page', () => {
  it('shows the status, the counts, the shows and the errors', async () => {
    setup();
    expect(await screen.findByText(/Waiting: someone is watching and the server is busy/)).toBeTruthy();
    expect(screen.getByText('Intros found').nextSibling?.textContent).toBe('15');
    expect(screen.getByText('Errors', { selector: 'p' }).nextSibling?.textContent).toBe('1');
    expect(screen.getByRole('button', { name: 'Severance' })).toBeTruthy();
    expect(screen.getByText('Invalid data found when processing input')).toBeTruthy();
    expect(screen.getByText(/Severance · S02E04/)).toBeTruthy();
  });

  it('shows how far the credits of movies are, and which movie is being looked at', async () => {
    setup('/admin/intros', { ...overview, status: { ...overview.status, state: 'running', waitingFor: null, runningMovie: { movieId: 5, title: 'Interstellar' }, movies: { total: 12, analyzed: 9, credits: 7, pending: 3, errors: 0 } } });
    expect(await screen.findByText('Looking for the credits of Interstellar')).toBeTruthy();
    expect(screen.getByText('Movies analysed').nextSibling?.textContent).toBe('9');
    expect(screen.getByText('Movie credits found').nextSibling?.textContent).toBe('7');
  });

  it('lists movies with their credits and sets them by hand', async () => {
    const calls = setup('/admin/intros', { ...overview, status: { ...overview.status, movies: { total: 3, analyzed: 2, credits: 2, pending: 1, errors: 0, manual: 1 } } });
    const section = await screen.findByRole('region', { name: 'Movies' });
    expect(await within(section).findByText('2:43:20–2:49:00')).toBeTruthy();
    expect(within(section).getByText('Not analysed yet')).toBeTruthy();
    // Search narrows the list.
    await userEvent.type(within(section).getByLabelText('Search movies'), 'arr');
    expect(within(section).queryByText('Interstellar')).toBeNull();
    expect(within(section).getByText('manual')).toBeTruthy();
    await userEvent.clear(within(section).getByLabelText('Search movies'));

    await userEvent.click(within(section).getByRole('button', { name: 'Edit the credits of Interstellar' }));
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Credits start') as HTMLInputElement).value).toBe('2:43:20');
    await userEvent.clear(within(dialog).getByLabelText('Credits start'));
    await userEvent.type(within(dialog).getByLabelText('Credits start'), '2:40:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ url: '/api/admin/segments/movies/5', body: { credits: { start: 9600, end: 10140 }, postCredits: null } });

    // A correction by hand can be removed: the movie is looked at again.
    await userEvent.click(within(section).getByRole('button', { name: 'Remove the correction of Arrival' }));
    expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/admin/segments/movies/6');
  });

  it('lists results per episode and re-analyses a season', async () => {
    const calls = setup('/admin/intros?show=3');
    expect(await screen.findByText('Good News About Hell')).toBeTruthy();
    expect(screen.getByText('3:32–4:32')).toBeTruthy();
    expect(screen.getByText('medium')).toBeTruthy();
    expect(screen.getByText('manual')).toBeTruthy();
    expect(screen.getByText('Not analysed yet')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Analyse season again' }));
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/admin/segments/analyze', body: { scope: 'season', showId: 3, seasonNumber: 1 } });
    // A manual correction can be removed; automatic results can be analysed again.
    await userEvent.click(screen.getByRole('button', { name: 'Remove correction of episode 2' }));
    expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/admin/segments/episodes/11');
  });

  it('saves corrected times and checks them first', async () => {
    const calls = setup('/admin/intros?show=3');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit episode 1' }));
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Intro start') as HTMLInputElement).value).toBe('3:32');
    await userEvent.clear(within(dialog).getByLabelText('Intro end'));
    await userEvent.type(within(dialog).getByLabelText('Intro end'), '3:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Each end must be after its start.')).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText('Intro end'));
    await userEvent.type(within(dialog).getByLabelText('Intro end'), '4:40');
    await userEvent.clear(within(dialog).getByLabelText('Credits start'));
    await userEvent.clear(within(dialog).getByLabelText('Credits end'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ url: '/api/admin/segments/episodes/10', body: { intro: { start: 212, end: 280 }, credits: null, postCredits: null } });
  });

  it('explains that corrections here apply to this server and go to vidalune.com as a suggestion', async () => {
    setup();
    expect(await screen.findByText(/applies to this server straight away and is sent to vidalune.com as a suggestion/)).toBeTruthy();
    expect(screen.getByText(/A correction made by Vidalune itself always goes first/)).toBeTruthy();
  });

  it('shows a part set by Vidalune, which goes before a correction made here', async () => {
    setup('/admin/intros?show=3');
    expect(await screen.findByText('Hide and Seek')).toBeTruthy();
    expect(screen.getByText('Vidalune').getAttribute('title')).toBe('Set by Vidalune; it goes before your correction.');
  });

  it('shows what came from other servers and how many agree (shared detection)', async () => {
    setup('/admin/intros?show=3');
    expect(await screen.findByText('The You You Are')).toBeTruthy();
    expect(screen.getByText('other servers')).toBeTruthy();
    expect(screen.getByText('Verified').getAttribute('title')).toBe('Three or more Vidalune servers found the same.');
    expect(screen.getByText('Pending')).toBeTruthy();
    // Without shared detection, no labels.
    expect(screen.getAllByText(/^(Verified|Shared|Pending)$/)).toHaveLength(2);
  });

  it('shows viewer reports at the episode and handles them', async () => {
    const calls = setup('/admin/intros?show=3');
    const list = await screen.findByRole('list', { name: 'Reports for episode 1' });
    expect(within(list).getByText('Intro: ends too late')).toBeTruthy();
    expect(within(list).getByText('at 4:35')).toBeTruthy();
    expect(within(list).getByText('Sam')).toBeTruthy();
    await userEvent.click(within(list).getByRole('button', { name: /Handled/ }));
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/admin/segments/reports/77/resolve')).toBe(true);
  });

  it('counts open reports and explains them', async () => {
    setup();
    expect(await screen.findByText('Viewer reports')).toBeTruthy();
    expect(screen.getByText(/Viewers can report in the player/)).toBeTruthy();
  });
});
