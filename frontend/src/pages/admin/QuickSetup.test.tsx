import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The panels are tested on their own; here the way through them and the overview.
vi.mock('./Libraries', () => ({ LibrariesPanel: ({ guide }: { guide?: boolean }) => <p>libraries panel{guide ? ' (guide)' : ''}</p> }));
vi.mock('./Cloud', () => ({ CloudPage: ({ part }: { part?: string }) => <p>cloud {part}</p> }));
vi.mock('./HistoryImport', () => ({ HistoryImport: ({ onImported }: { onImported?: () => void }) => <button onClick={onImported}>import now</button> }));
vi.mock('./ArrSettings', () => ({ ArrSettingsPage: () => <p>arr panel</p> }));
vi.mock('./RequestHandling', () => ({ RequestHandling: () => <p>requests panel</p> }));
vi.mock('./SeerrSettings', () => ({ SeerrSettings: () => <p>seerr panel</p> }));
vi.mock('./BazarrSettings', () => ({ BazarrSettings: () => <p>bazarr panel</p> }));
vi.mock('./LidarrSettings', () => ({ LidarrSettings: () => <p>lidarr panel</p> }));

import { QuickSetupPage, SetupReminder } from './QuickSetup';

afterEach(() => vi.unstubAllGlobals());

const direct = (portOpen: boolean) => ({ configured: true, dnsReady: true, tlsReady: true, portOpen });

function setup(over: Record<string, unknown> = {}, path = '/admin/setup') {
  const saved: unknown[] = [];
  let guide = { open: true, step: 'libraries', history: false, install: 'docker', mediaRoots: ['/media'], ...(over.guide as object) };
  const answers: Record<string, unknown> = {
    '/api/libraries': { libraries: [], mediaRoots: ['/media'] },
    '/api/admin/cloud': { account: null },
    '/api/admin/seerr': { hasKey: false },
    '/api/admin/arr': { sonarr: { hasKey: false }, radarr: { hasKey: false } },
    '/api/admin/bazarr': { hasKey: false },
    '/api/admin/lidarr': { hasKey: false },
    ...over,
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/setup-guide') {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        saved.push(body);
        guide = { ...guide, ...body };
      }
      return Response.json(guide);
    }
    return Response.json(answers[url] ?? {});
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/setup" element={<QuickSetupPage />} />
          <Route path="/admin/dashboard" element={<SetupReminder />} />
          <Route path="/" element={<p>home page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return saved;
}

/** One line of the overview, which must have this status. */
const row = (name: string, status: string) => {
  const line = within(screen.getByText(name, { selector: 'p' }).closest('li')!);
  expect(line.getByText(status)).toBeTruthy();
  return line;
};

describe('Quick Setup', () => {
  it('walks through every step, remembers where you are and ends at home', async () => {
    const saved = setup();
    expect(await screen.findByText('libraries panel (guide)')).toBeTruthy();
    expect(screen.getByText(/runs in Docker/)).toBeTruthy();
    const skip = () => userEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    await skip();
    expect(await screen.findByText('cloud account')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Vidalune account' }));
    await skip();
    // Not linked: the port means nothing yet, so the step points at the account.
    expect(await screen.findByRole('button', { name: 'Link account' })).toBeTruthy();
    expect(screen.queryByText('cloud remote')).toBeNull();
    await skip();
    for (const panel of ['arr', 'requests', 'seerr', 'bazarr', 'lidarr']) expect(await screen.findByText(`${panel} panel`)).toBeTruthy();
    await skip();
    await userEvent.click(await screen.findByRole('button', { name: 'import now' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('home page')).toBeTruthy();
    expect(saved).toEqual([{ step: 'account' }, { step: 'remote' }, { step: 'services' }, { step: 'history' }, { history: true }, { step: 'overview' }, { open: false, step: 'libraries' }]);
  });

  it('goes on where you left off', async () => {
    setup({ guide: { step: 'account' } });
    expect(await screen.findByText('cloud account')).toBeTruthy();
  });

  it('says what is ready, not set up and in need of attention, from the server itself', async () => {
    setup({
      guide: { step: 'overview' },
      '/api/libraries': { libraries: [{ id: 1, name: 'Movies', available: true, lastScanStatus: 'ok' }, { id: 2, name: 'Shows', available: false }], mediaRoots: [] },
      '/api/admin/cloud': { account: 'me@example.com', directAccess: direct(false) },
      '/api/admin/arr': { sonarr: { hasKey: true }, radarr: { hasKey: false } },
    });
    expect(await screen.findByText(/cannot read this well: Shows\./)).toBeTruthy();
    expect(row('Libraries', 'Needs attention').getByRole('button', { name: 'Open Libraries' })).toBeTruthy();
    expect(row('Vidalune account', 'Ready').queryByRole('button')).toBeNull();
    expect(row('Away from home', 'Not set up').getByText(/only works at home/)).toBeTruthy();
    expect(row('Other services', 'Ready').getByText('Connected: Sonarr.')).toBeTruthy();
    await userEvent.click(row('Watch history', 'Not set up').getByRole('button'));
    expect(await screen.findByRole('button', { name: 'import now' })).toBeTruthy();
  });

  it('offers "Next" once a step is set up and shows the port when linked', async () => {
    setup({ guide: { step: 'remote' }, '/api/admin/cloud': { account: 'me@example.com', directAccess: direct(true) } });
    expect(await screen.findByText('cloud remote')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
  });
});

describe('the reminder on the dashboard', () => {
  it('shows until it is put away', async () => {
    const saved = setup({}, '/admin/dashboard');
    expect((await screen.findByRole('link', { name: 'Continue' })).getAttribute('href')).toBe('/admin/setup');
    await userEvent.click(screen.getByRole('button', { name: 'Do not show again' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull());
    expect(saved).toEqual([{ open: false }]);
  });

  it('never shows on a server that is set up', async () => {
    setup({ guide: { open: false } }, '/admin/dashboard');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/not finished/)).toBeNull();
  });
});
