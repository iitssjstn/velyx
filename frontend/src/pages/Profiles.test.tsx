import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProfilesPage } from './Profiles';
import { ProfileSettings } from '../components/ProfileSettings';

const switchProfile = vi.fn(async () => undefined);
const setUser = vi.fn();
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ switchProfile, setUser, user: { id: 1, username: 'justin', displayName: null, role: 'admin', avatarUrl: null, language: 'en', profile: { id: 1, name: 'justin', color: 'violet', maxAge: null, hasPin: false, main: true, avatarUrl: null, count: 2 } } }),
  displayName: () => 'justin',
}));

const list = {
  current: 1,
  canManage: true,
  max: 5,
  colors: ['violet', 'blue'],
  ages: [6, 9, 12, 14, 16],
  profiles: [
    { id: 1, name: 'justin', color: 'violet', maxAge: null, hasPin: false, main: true, avatarUrl: null },
    { id: 7, name: 'Noor', color: 'blue', maxAge: 9, hasPin: true, main: false, avatarUrl: null },
  ],
};

let listed: typeof list & { needPin?: number[] } = list;
let calls: Array<{ url: string; method: string; body: unknown }> = [];
function setup(ui: React.ReactNode) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url === '/api/profiles' && (init?.method ?? 'GET') === 'GET') return json(listed);
    if (url === '/api/profiles') return json({ ...list.profiles[1], id: 8, name: 'Sam', maxAge: 6, hasPin: false });
    return json({}, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
  switchProfile.mockClear();
});

describe('who is watching', () => {
  it('switches to a profile without a PIN at once, and asks the PIN of a protected one', async () => {
    const chosen = vi.fn();
    setup(<ProfilesPage onChosen={chosen} />);
    expect(await screen.findByText("Who's watching?")).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'justin' }));
    expect(switchProfile).toHaveBeenCalledWith(1, undefined);
    expect(chosen).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Manage profiles' }).getAttribute('href')).toBe('/account/profiles');
    await userEvent.click(screen.getByRole('button', { name: /Noor, Kids 9\+, Protected with a PIN/ }));
    const pin = await screen.findByLabelText('PIN of Noor');
    await userEvent.type(pin, '4321');
    await waitFor(() => expect(switchProfile).toHaveBeenLastCalledWith(7, '4321'));
  });
});

describe('profile settings', () => {
  it('warns when a kids profile could switch to a profile without a PIN', async () => {
    listed = { ...list, needPin: [1] };
    setup(<ProfileSettings />);
    expect((await screen.findByRole('status')).textContent).toContain('Give justin a PIN');
  });

  it('shows no warning when every way out has a PIN', async () => {
    listed = list;
    setup(<ProfileSettings />);
    await screen.findByRole('button', { name: 'Add a profile' });
    expect(screen.queryByText(/without a PIN/)).toBeNull();
  });

  it('adds a kids profile with a PIN', async () => {
    setup(<ProfileSettings />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a profile' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Sam');
    await userEvent.selectOptions(screen.getByLabelText('Kids profile'), '6');
    await userEvent.type(screen.getByLabelText('New PIN (4 digits)'), '12');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('New PIN (4 digits)'), '34');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Sam', color: 'violet', maxAge: 6, pin: '1234' }));
  });
});
