import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { LidarrSettings } from './LidarrSettings';
import { MusicBrainzSettings } from './MusicBrainzSettings';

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

const empty = { url: '', hasKey: false, qualityProfileId: null, metadataProfileId: null, rootFolder: '', ready: false };
const options = { qualityProfiles: [{ id: 1, name: 'Lossless' }], metadataProfiles: [{ id: 2, name: 'Standard' }], rootFolders: [{ path: '/music', freeSpace: 1 }] };

describe('Lidarr settings', () => {
  it('connects Lidarr, then asks for a profile and folder before requests are on', async () => {
    let saved: Record<string, unknown> = empty;
    const calls = stub((c) => {
      if (c.url === '/api/admin/lidarr/options') return options;
      if (c.method === 'PUT') {
        const body = c.body as Record<string, unknown>;
        saved = { ...saved, url: body.url, hasKey: true, ...('qualityProfileId' in body ? { qualityProfileId: body.qualityProfileId, metadataProfileId: body.metadataProfileId, rootFolder: body.rootFolder, ready: true } : {}) };
        return { ...saved, version: '2.9.6' };
      }
      return saved;
    });
    show(<LidarrSettings />);
    await userEvent.type(await screen.findByLabelText('Lidarr address'), 'http://nas:8686');
    await userEvent.type(screen.getByLabelText('Lidarr API key'), 'abcdef1234567890');
    await userEvent.click(screen.getByRole('button', { name: 'Test and save' }));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ url: 'http://nas:8686', apiKey: 'abcdef1234567890' });
    expect(await screen.findByText('Connected (Lidarr 2.9.6).')).toBeTruthy();
    expect(screen.getByText(/until then nobody can ask for music/)).toBeTruthy();
    await userEvent.selectOptions(await screen.findByLabelText('Quality profile'), '1');
    await userEvent.selectOptions(screen.getByLabelText('Metadata profile'), '2');
    await userEvent.selectOptions(screen.getByLabelText('Music folder'), '/music');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ url: 'http://nas:8686', qualityProfileId: 1, metadataProfileId: 2, rootFolder: '/music' }));
    expect(await screen.findByText('Requests are on: people find them under Music → Requests.')).toBeTruthy();
  });

  it('never shows the saved key, and can disconnect', async () => {
    const calls = stub((c) => (c.url === '/api/admin/lidarr/options' ? options : c.method === 'PUT' ? { ...empty, version: null } : { ...empty, url: 'http://nas:8686', hasKey: true, qualityProfileId: 1, metadataProfileId: 2, rootFolder: '/music', ready: true }));
    show(<LidarrSettings />);
    const key = await screen.findByLabelText('Lidarr API key');
    expect((key as HTMLInputElement).value).toBe('');
    expect(key.getAttribute('placeholder')).toBe('Saved; leave empty to keep it');
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ url: '' }));
  });
});

describe('MusicBrainz settings', () => {
  const status = { enabled: true, albums: 10, matched: 7, waiting: 2, covers: 3, running: false, lastError: null };
  it('turns it on with a contact address, and shows how far it is', async () => {
    let config = { enabled: false, contact: '', url: 'https://musicbrainz.org', covers: true, status: { ...status, enabled: false } };
    const calls = stub((c) => {
      if (c.method === 'PUT') config = { ...(c.body as typeof config), status };
      if (c.method === 'POST') return { status: { ...status, running: true } };
      return config;
    });
    show(<MusicBrainzSettings />);
    await userEvent.click(await screen.findByLabelText('Fill in music details from MusicBrainz'));
    expect((screen.getByRole('button', { name: 'Test and save' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Contact (e-mail or web address)'), 'me@example.org');
    await userEvent.click(screen.getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ enabled: true, contact: 'me@example.org', url: 'https://musicbrainz.org', covers: true }));
    expect(await screen.findByText('7 of 10 albums found · 3 covers fetched · 2 still to look at')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Look up now' }));
    expect(await screen.findByText('Looking up albums…')).toBeTruthy();
  });
});
