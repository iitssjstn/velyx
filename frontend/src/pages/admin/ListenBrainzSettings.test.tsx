import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ListenBrainzSettings } from './ListenBrainzSettings';
import { MusicDiscoveries } from '../../components/music/MusicDiscoveries';

afterEach(() => vi.unstubAllGlobals());

type Call = { url: string; method: string; body: unknown };
function stub(answer: (call: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : null };
    calls.push(call);
    return new Response(JSON.stringify(answer(call)), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  return calls;
}
const show = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

const status = { artists: 4, similar: 30, error: null, sentThisWeek: 2, lidarr: true };

describe('ListenBrainz settings', () => {
  it('turns ListenBrainz on with automatic sends and a weekly limit', async () => {
    let saved: Record<string, unknown> = { enabled: false, discover: 'auto', perWeek: 10, status };
    const calls = stub((c) => {
      if (c.method === 'PUT') saved = { ...(c.body as object), status };
      return saved;
    });
    show(<ListenBrainzSettings />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Use ListenBrainz for similar artists' }));
    await userEvent.selectOptions(screen.getByLabelText('Albums per week at most'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ enabled: true, discover: 'auto', perWeek: 30 }));
    expect(await screen.findByText(/4 artists looked up/)).toBeTruthy();
  });

  it('warns when new music is asked for without Lidarr', async () => {
    stub(() => ({ enabled: true, discover: 'suggest', perWeek: 10, status: { ...status, lidarr: false } }));
    show(<ListenBrainzSettings />);
    expect(await screen.findByText(/New music needs Lidarr/)).toBeTruthy();
    expect(screen.queryByLabelText('Albums per week at most')).toBeNull();
  });
});

describe('new music for the library', () => {
  const item = { id: 7, artist: 'Mara Vale', because: 'Nina Low', albumMbid: 'x', title: 'Low Tide', year: 2020, cover: null, state: 'suggested', download: null, error: null, sentAt: null, createdAt: 1 };

  it('sends a suggestion to Lidarr, or skips it', async () => {
    const calls = stub((c) => {
      if (c.url.endsWith('/send')) return { ...item, state: 'sent' };
      if (c.url.endsWith('/dismiss')) return item;
      return { active: true, discover: 'suggest', perWeek: 10, sentThisWeek: 0, items: [item] };
    });
    show(<MusicDiscoveries />);
    expect(await screen.findByText('Like Nina Low')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send to Lidarr: Low Tide' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/music/discoveries/7/send' && c.method === 'POST')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Skip: Low Tide' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/admin/music/discoveries/7/dismiss')).toBe(true));
  });

  it('shows nothing while new music is off and nothing was found', async () => {
    stub(() => ({ active: false, discover: 'off', perWeek: 10, sentThisWeek: 0, items: [] }));
    const { container } = show(<MusicDiscoveries />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
