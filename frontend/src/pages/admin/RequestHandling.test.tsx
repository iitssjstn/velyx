import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RequestHandling } from './RequestHandling';

afterEach(() => vi.unstubAllGlobals());

const settings = {
  via: 'seerr',
  autoApprove: false,
  radarr: { qualityProfileId: null, rootFolder: '', connected: true, ready: false },
  sonarr: { qualityProfileId: null, rootFolder: '', connected: false, ready: false },
  seerr: true,
  catalog: true,
};

function setup() {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });
      const answer =
        url === '/api/admin/requests' && method === 'GET'
          ? settings
          : url === '/api/admin/requests/radarr/options'
            ? { profiles: [{ id: 4, name: 'HD-1080p' }], folders: [{ path: '/movies', freeSpace: null }] }
            : url === '/api/admin/requests' && method === 'PUT'
              ? { ...settings, via: 'vidalune', imported: 3 }
              : {};
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RequestHandling />
    </QueryClientProvider>,
  );
  return calls;
}

describe('who handles requests', () => {
  it('chooses Vidalune with Radarr’s profile and folder, and says Sonarr is not connected', async () => {
    const calls = setup();
    const user = userEvent.setup();
    // Seerr is chosen: no Radarr/Sonarr choices yet.
    expect(await screen.findByLabelText('Seerr')).toHaveProperty('checked', true);
    expect(screen.queryByLabelText('Quality profile')).toBeNull();
    await user.click(screen.getByLabelText('Vidalune (Sonarr and Radarr)'));
    expect(screen.getByText('Connect Sonarr above first.')).toBeTruthy();
    await user.selectOptions(await screen.findByLabelText('Quality profile'), '4');
    await user.selectOptions(screen.getByLabelText('Folder'), '/movies');
    expect(screen.getByText('Ready: requests go to Radarr.')).toBeTruthy();
    await user.click(screen.getByLabelText(/Approve everyone's requests straight away/));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const put = calls.find((c) => c.method === 'PUT');
    expect(JSON.parse(put!.body!)).toEqual({ via: 'vidalune', autoApprove: true, radarr: { qualityProfileId: 4, rootFolder: '/movies' }, sonarr: { qualityProfileId: null, rootFolder: '' } });
  });
});
