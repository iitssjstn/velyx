import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BazarrSettings } from './BazarrSettings';

afterEach(() => vi.unstubAllGlobals());

function setup(saved: { url: string; hasKey: boolean }) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({ url, method, body });
      const answer = method === 'PUT' ? (body.url ? { url: body.url, hasKey: true, version: '1.5.1' } : { url: '', hasKey: false, version: null }) : method === 'POST' ? { ...saved, version: '1.5.1', connected: true } : saved;
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BazarrSettings />
    </QueryClientProvider>,
  );
  return calls;
}

describe('BazarrSettings', () => {
  it('connects Bazarr with its address and key, and shows its version', async () => {
    const calls = setup({ url: '', hasKey: false });
    const save = await screen.findByRole('button', { name: 'Test and save' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Bazarr address'), 'http://nas:6767');
    await userEvent.type(screen.getByLabelText('Bazarr API key'), 'abcdef1234567890');
    await userEvent.click(save);
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ url: '/api/admin/bazarr', method: 'PUT', body: { url: 'http://nas:6767', apiKey: 'abcdef1234567890' } });
    expect(await screen.findByText('Connected (Bazarr 1.5.1).')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open Bazarr/ }).getAttribute('href')).toBe('http://nas:6767');
  });

  it('keeps the saved key when only the address is saved again, and can disconnect', async () => {
    const calls = setup({ url: 'http://nas:6767', hasKey: true });
    expect((await screen.findByLabelText('Bazarr API key')).getAttribute('placeholder')).toBe('Saved; leave empty to keep it');
    await userEvent.click(screen.getByRole('button', { name: 'Test and save' }));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ url: 'http://nas:6767' });
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ url: '' });
  });
});
