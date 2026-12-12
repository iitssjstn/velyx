import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HistoryImport, guessTarget } from './HistoryImport';

afterEach(() => vi.unstubAllGlobals());

const targets = [
  { id: 1, name: 'justin', profileOf: null },
  { id: 5, name: 'Anna', profileOf: null },
  { id: 6, name: 'Sam', profileOf: 'justin' },
];
const result = { movies: 12, episodes: 340, inProgress: 3, unchanged: 0, missing: 2, missingTitles: ['Old Film (1950)', 'Gone · S01E01'] };

function setup() {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      calls.push({ url, body });
      const answer = url.endsWith('/users')
        ? { users: [{ id: '1', name: 'justin', full: true }, { id: '7', name: 'anna', full: false }, { id: '9', name: 'guest', full: false }], targets }
        : { results: body.pairs.map((p: { from: string; to: number }) => ({ ...p, ...result })) };
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HistoryImport />
    </QueryClientProvider>,
  );
  return calls;
}

describe('HistoryImport', () => {
  it('matches people by name, a main account before a profile', () => {
    expect(guessTarget(' Anna ', targets)).toBe(5);
    expect(guessTarget('sam', targets)).toBe(6);
    expect(guessTarget('guest', targets)).toBeNull();
  });

  it('finds the Plex users, shows what comes along, then brings it', async () => {
    const calls = setup();
    const find = screen.getByRole('button', { name: 'Find users' });
    expect((find as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Server address'), 'http://plex:32400');
    await userEvent.type(screen.getByLabelText('Plex token (of the server owner)'), 'abcdef1234567890');
    await userEvent.click(find);
    expect(calls[0]).toEqual({ url: '/api/admin/history-import/users', body: { source: 'plex', url: 'http://plex:32400', token: 'abcdef1234567890' } });

    // Matched by name; someone without a match is not brought.
    expect((await screen.findByLabelText('In Vidalune: justin') as HTMLSelectElement).value).toBe('1');
    expect((screen.getByLabelText('In Vidalune: anna') as HTMLSelectElement).value).toBe('5');
    expect((screen.getByLabelText('In Vidalune: guest') as HTMLSelectElement).value).toBe('');
    expect(screen.getAllByText(/Only what was watched/)).toHaveLength(2);
    await userEvent.selectOptions(screen.getByLabelText('In Vidalune: guest'), 'Sam (profile of justin)');

    // Bringing it only after looking at the preview.
    const bring = screen.getByRole('button', { name: 'Bring it' });
    expect((bring as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Show what will come along' }));
    expect(calls[1].body).toMatchObject({ pairs: [{ from: '1', to: 1 }, { from: '7', to: 5 }, { from: '9', to: 6 }], apply: false });
    expect(await screen.findByText('This will come along')).toBeTruthy();
    expect(screen.getAllByText('12 movies and 340 episodes watched, 3 resume points')).toHaveLength(3);
    expect(screen.getAllByText('2 not in your libraries')).toHaveLength(3);

    await userEvent.click(bring);
    expect(calls[2].body).toMatchObject({ apply: true });
    expect(await screen.findByText('Brought along')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Bring it' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks Jellyfin for its API key instead', async () => {
    setup();
    await userEvent.click(screen.getByLabelText('Jellyfin'));
    expect(screen.getByLabelText('Jellyfin API key')).toBeTruthy();
    expect(screen.getByText(/Dashboard → API Keys/)).toBeTruthy();
  });
});
