import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SaveSmartCollection } from './Browse';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderSave(existing: { id: number; name: string } | null) {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SaveSmartCollection kind="movies" query={{ yearFrom: '1990', yearTo: '1999' }} summary="1990–1999" existing={existing} onDone={onDone} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, onDone };
}

describe('changing a smart collection', () => {
  it('changes the filter and name of the one it was opened from', async () => {
    const { calls, onDone } = renderSave({ id: 7, name: 'Seventies' });
    const name = screen.getByLabelText('Name') as HTMLInputElement;
    expect(name.value).toBe('Seventies');
    await userEvent.clear(name);
    await userEvent.type(name, 'Nineties');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls).toContainEqual({ method: 'PUT', url: '/api/collections/smart/7', body: { name: 'Nineties', kind: 'movies', query: { yearFrom: '1990', yearTo: '1999' } } });
  });

  it('can save the changed filter as a new one instead', async () => {
    const { calls, onDone } = renderSave({ id: 7, name: 'Seventies' });
    await userEvent.click(screen.getByRole('button', { name: 'Save as new' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/collections/smart']);
  });

  it('only offers a new one when not opened from a saved one', () => {
    renderSave(null);
    expect(screen.queryByRole('button', { name: 'Save as new' })).toBeNull();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
  });
});
