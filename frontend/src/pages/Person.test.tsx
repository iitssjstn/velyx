import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PersonPage } from './Person';
import { CastRow } from '../components/People';
import { personHref, personTitleHref, socialLinks } from '../lib/person';

afterEach(() => vi.unstubAllGlobals());

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const person = {
  tmdbId: 10297,
  name: 'Matthew McConaughey',
  profilePath: '/mm.jpg',
  biography: 'American actor.',
  birthday: '1969-11-04',
  deathday: null,
  age: 57,
  placeOfBirth: 'Uvalde, Texas, USA',
  knownFor: 'Acting',
  socials: { instagram: 'https://www.instagram.com/officiallymcconaughey', x: null, tiktok: null, facebook: 'javascript:alert(1)', youtube: null, imdb: 'https://www.imdb.com/name/nm0000190' },
  library: [{ type: 'movie', id: 7, tmdbId: 157336, title: 'Interstellar', year: 2014, posterPath: null, role: 'Cooper' }],
  other: [{ type: 'show', id: null, tmdbId: 46648, title: 'True Detective', year: 2014, posterPath: null, role: 'Rust Cohle' }],
  complete: true,
};

function setup({ seerr = true, status = 200 }: { seerr?: boolean; status?: number } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url === '/api/seerr') return json({ enabled: seerr });
    if (url === '/api/people/10297') return status === 200 ? json(person) : json({ error: 'Person not found.' }, status);
    return json({}, 404);
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/person/10297']}>
        <Routes>
          <Route path="/person/:id" element={<PersonPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('person page', () => {
  it('shows who the person is, their accounts, and what they played in', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Matthew McConaughey' })).toBeTruthy();
    expect(screen.getByText('Uvalde, Texas, USA')).toBeTruthy();
    expect(screen.getByText(/57 years old/)).toBeTruthy();
    expect(screen.getByText('American actor.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Instagram/ }).getAttribute('href')).toBe('https://www.instagram.com/officiallymcconaughey');
    expect(screen.getByRole('link', { name: /IMDb/ }).getAttribute('rel')).toBe('noopener noreferrer');
    // Not an https link: not shown.
    expect(screen.queryByRole('link', { name: /Facebook/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'In your library' })).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: /True Detective/ }));
    expect(screen.getByTestId('where').textContent).toBe('/request/tv/46648');
  });

  it('opens a title in the library on its own page; without Seerr the rest is not a link', async () => {
    setup({ seerr: false });
    await screen.findByRole('heading', { name: 'Matthew McConaughey' });
    expect(screen.queryByRole('link', { name: /True Detective/ })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: /Interstellar/ }));
    expect(screen.getByTestId('where').textContent).toBe('/movies/7');
  });

  it('says the person does not exist when the server does not know them', async () => {
    setup({ status: 404 });
    expect(await screen.findByText('This page does not exist')).toBeTruthy();
  });
});

describe('cast row', () => {
  it('opens the person page for someone with a TMDB id', async () => {
    render(
      <MemoryRouter initialEntries={['/movies/1']}>
        <Routes>
          <Route path="/movies/1" element={<CastRow cast={[{ id: 1, tmdbId: 10297, name: 'Matthew McConaughey', profilePath: null, role: 'Cooper' }, { id: 2, tmdbId: null, name: 'Nobody Known', profilePath: null, role: null }]} />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: /Nobody Known/ })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: /Matthew McConaughey/ }));
    expect(screen.getByTestId('where').textContent).toBe('/person/10297');
  });

  it('links (pure)', () => {
    expect(personHref(0)).toBeNull();
    expect(personHref(5)).toBe('/person/5');
    expect(personTitleHref({ type: 'show', id: 3, tmdbId: 9, title: 'x', year: null, posterPath: null, role: null }, false)).toBe('/shows/3');
    expect(personTitleHref({ type: 'movie', id: null, tmdbId: 9, title: 'x', year: null, posterPath: null, role: null }, true)).toBe('/request/movie/9');
    expect(socialLinks({ instagram: null, x: 'https://x.com/a', tiktok: 'http://bad', facebook: null, youtube: null, imdb: null }).map((s) => s.name)).toEqual(['X']);
  });
});
