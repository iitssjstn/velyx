import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The pages themselves are tested on their own; here only the navigation around them.
vi.mock('./Dashboard', () => ({ DashboardPage: () => <p>dashboard page</p> }));
vi.mock('./Logs', () => ({ LogsPage: () => <p>logs page</p> }));
vi.mock('./Backup', () => ({ BackupPage: () => <p>backup page</p> }));
vi.mock('./Integrations', () => ({ IntegrationsPage: () => <p>integrations page</p> }));
vi.mock('./SettingsPanels', () => ({ MaintenancePage: () => <p>maintenance page</p> }));
vi.mock('./Segments', () => ({ SegmentsPage: () => <p>intros page</p> }));

import AdminLayout from './AdminLayout';

afterEach(() => vi.unstubAllGlobals());

function setup(path: string) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ unread: 3 }), { status: 200 })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/*" element={<AdminLayout />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('admin side navigation', () => {
  it('groups every admin section and marks the current one', async () => {
    setup('/admin/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Admin sections' });
    for (const group of ['System monitoring', 'Content & libraries', 'Integrations & maintenance', 'Users & permissions']) {
      expect(within(nav).getByRole('heading', { name: group })).toBeTruthy();
    }
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href')).sort()).toEqual(
      ['dashboard', 'activity', 'logs', 'audit', 'notifications', 'libraries', 'metadata', 'health', 'intros', 'playback', 'optimization', 'cleanup', 'integrations', 'cloud', 'maintenance', 'server', 'setup', 'backup', 'users']
        .map((s) => `/admin/${s}`)
        .sort(),
    );
    expect(within(nav).getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBe('page');
    expect(await within(nav).findByLabelText('3 unread')).toBeTruthy();
    expect(screen.getByText('dashboard page')).toBeTruthy();
  });

  it('runs the side navigation to the bottom of the page: the bottom room sits in the content column', async () => {
    setup('/admin/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Admin sections' });
    const layout = nav.parentElement!;
    // <main> keeps pb-16 for every page; in Beheer that room moves next to the navigation, not below it.
    expect(layout.className).toContain('md:-mb-16');
    expect(nav.nextElementSibling!.className).toContain('md:pb-16');
    expect(await screen.findByText('dashboard page')).toBeTruthy();
  });

  it('opens another section and closes the folded menu on small screens', async () => {
    setup('/admin/logs');
    const toggle = screen.getByRole('button', { name: 'Logs' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(screen.getByRole('link', { name: 'Backup' }));
    expect(screen.getByText('backup page')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Backup' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('has the Intros & credits page again (corrections here apply to this server and go to vidalune.com)', async () => {
    setup('/admin/intros');
    expect(await screen.findByText('intros page')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Admin sections' });
    expect(within(nav).getByRole('link', { name: /Intros & credits/ }).getAttribute('href')).toBe('/admin/intros');
  });

  it('sends the old Sonarr & Radarr address to Integrations', async () => {
    setup('/admin/arr');
    expect(await screen.findByText('integrations page')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Integrations' }).getAttribute('aria-current')).toBe('page');
  });
});
