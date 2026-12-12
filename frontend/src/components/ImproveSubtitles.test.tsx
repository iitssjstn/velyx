import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImproveSubtitles, startLanguage, type ImproveInfo, type ImproveJob } from './ImproveSubtitles';
import { setLanguage } from '../i18n';
import type { SubtitleOption } from '../lib/types';

const languages = [
  { code: 'nl', name: 'Dutch' },
  { code: 'en', name: 'English' },
];
const subtitles = [{ key: 'ext-3', label: 'English', language: 'en' }];
const job = (state: ImproveJob['state'], x: Partial<ImproveJob> = {}): ImproveJob => ({ action: 'search', state, language: 'nl', subtitle: null, error: null, startedAt: 1000, finishedAt: state === 'running' ? null : 2000, ...x });
const option: SubtitleOption = { key: 'ext-4', kind: 'external', label: 'Dutch', language: 'nl', forced: false, isDefault: false, url: '/api/subtitles/4.vtt?v=2000', delay: 0 };
const info = (x: Partial<ImproveInfo> = {}): ImproveInfo => ({ available: true, languages, subtitles, job: null, result: null, ...x });

function mount(onResult = vi.fn(), defaultLanguage = 'nl') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ImproveSubtitles fileId={7} defaultLanguage={defaultLanguage} onResult={onResult} />
    </QueryClientProvider>,
  );
  return onResult;
}

function stub(answers: { get: () => ImproveInfo; post?: [number, unknown] }) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    const [status, body] = method === 'POST' ? (answers.post ?? [202, { job: job('running') }]) : [200, answers.get()];
    return new Response(JSON.stringify(body), { status });
  }));
  return calls;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await setLanguage('en');
});

describe('ImproveSubtitles', () => {
  it('shows nothing when Bazarr is not connected or does not know the video', async () => {
    const calls = stub({ get: () => ({ available: false, reason: 'off', job: null, result: null }) });
    mount();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url).toBe('/api/media/7/subtitles/improve');
    expect(screen.queryByText('Improve subtitle')).toBeNull();
  });

  it('searches in the viewer\'s language, and hands the player the subtitle once Bazarr is done', async () => {
    let answer = info();
    const calls = stub({ get: () => answer });
    const onResult = mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Improve subtitle' }));
    expect((screen.getByRole('combobox', { name: 'Language' }) as HTMLSelectElement).value).toBe('nl');
    answer = info({ job: job('running') });
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(calls.find((c) => c.method === 'POST')).toEqual({ url: '/api/media/7/subtitles/improve', method: 'POST', body: { action: 'search', language: 'nl' } });
    expect(await screen.findByText('Searching for a subtitle…')).toBeTruthy();
    expect(onResult).not.toHaveBeenCalled();
    answer = info({ job: job('done'), result: option });
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(option), { timeout: 5000 });
  }, 10_000);

  it('syncs a subtitle next to the video, and translates only to another language', async () => {
    const calls = stub({ get: () => info() });
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Improve subtitle' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Sync with the sound' }));
    expect(screen.queryByRole('combobox', { name: 'Language' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ action: 'sync', subtitle: 'ext-3' });

    await userEvent.click(screen.getByRole('radio', { name: 'Translate' }));
    const to = screen.getByRole('combobox', { name: 'To' }) as HTMLSelectElement;
    expect([...to.options].map((o) => o.value)).toEqual(['nl']);
  });

  it('does not call a job the viewer did not see running a new result', async () => {
    stub({ get: () => info({ job: job('done'), result: option }) });
    const onResult = mount();
    await screen.findByRole('button', { name: 'Improve subtitle' });
    await new Promise((r) => setTimeout(r, 50));
    expect(onResult).not.toHaveBeenCalled();
  });

  it('starts with the viewer\'s language when Bazarr has it', () => {
    expect(startLanguage(languages, 'en')).toBe('en');
    expect(startLanguage(languages, 'eng')).toBe('en');
    expect(startLanguage(languages, 'fr')).toBe('nl');
    expect(startLanguage([], 'fr')).toBe('');
  });
});
