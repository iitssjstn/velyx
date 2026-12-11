import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { cardFacts, ContinueCard, PosterCard } from './Cards';
import { Artwork, RETRY_MS } from './Artwork';
import type { MovieCard, ShowCard } from '../lib/types';

const movie: MovieCard = {
  type: 'movie',
  id: 7,
  title: 'Interstellar',
  year: 2014,
  posterPath: '/p.jpg',
  backdropPath: null,
  rating: 8.4,
  runtime: 169,
  overview: null,
  genres: ['Adventure', 'Drama'],
  addedAt: 0,
  progress: { positionSec: 600, durationSec: 6000, completed: false },
  favorite: false,
};

describe('PosterCard', () => {
  it('links to the movie and shows progress', () => {
    render(
      <MemoryRouter>
        <PosterCard item={movie} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')[0]).toHaveProperty('pathname', '/movies/7');
    // Title under the poster, repeated in the hover details.
    expect(screen.getAllByText('Interstellar')).toHaveLength(2);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('10');
    expect(screen.getByRole('img', { name: 'Interstellar' }).getAttribute('src')).toBe('/api/images/w342/p.jpg');
  });

  it('marks fully watched shows', () => {
    const show: ShowCard = { type: 'show', id: 3, title: 'Breaking Bad', year: 2008, posterPath: null, backdropPath: null, rating: null, overview: null, genres: [], addedAt: 0, seasonCount: 1, episodeCount: 2, watchedCount: 2, favorite: false };
    render(
      <MemoryRouter>
        <PosterCard item={show} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')[0]).toHaveProperty('pathname', '/shows/3');
    expect(screen.getByTitle('Watched')).toBeTruthy();
  });

  it('labels what came this week: a new film, a new episode of an older series', () => {
    const now = Date.now();
    const { unmount } = render(
      <MemoryRouter>
        <PosterCard item={{ ...movie, addedAt: now - 60_000, progress: null }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('New')).toBeTruthy();
    unmount();
    const show: ShowCard = { type: 'show', id: 3, title: 'Lupin', year: 2021, posterPath: null, backdropPath: null, rating: null, overview: null, genres: [], addedAt: now - 60_000, showAddedAt: now - 90 * 86_400_000, seasonCount: 4, episodeCount: 20, watchedCount: 15, favorite: false };
    render(
      <MemoryRouter>
        <PosterCard item={show} />
      </MemoryRouter>,
    );
    expect(screen.getByText('New episode')).toBeTruthy();
    expect(screen.queryByText('New')).toBeNull();
  });

  it('says when the next episode of a series airs instead of the year, and the year without a date', () => {
    const d = new Date(Date.now() + 86_400_000);
    const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const show: ShowCard = { type: 'show', id: 3, title: 'Slow Horses', year: 2022, posterPath: null, backdropPath: null, rating: null, overview: null, genres: [], addedAt: 0, nextAirDate: tomorrow, seasonCount: 5, episodeCount: 30, watchedCount: 0, favorite: false };
    const { unmount } = render(<MemoryRouter><PosterCard item={show} /></MemoryRouter>);
    expect(screen.getByText('New: tomorrow')).toBeTruthy();
    expect(screen.queryByText('2022')).toBeNull();
    unmount();
    render(<MemoryRouter><PosterCard item={{ ...show, nextAirDate: null }} /></MemoryRouter>);
    expect(screen.getByText('2022')).toBeTruthy();
  });

});

describe('PosterCard hover details', () => {
  it('shows year, runtime, rating and genres from the card data, hidden until hover or focus', () => {
    render(
      <MemoryRouter>
        <PosterCard item={movie} />
      </MemoryRouter>,
    );
    expect(screen.getByText('2014 • 2h 49m')).toBeTruthy();
    expect(screen.getByText('8.4')).toBeTruthy();
    expect(screen.getByText('Adventure • Drama')).toBeTruthy();
    // Decorative for screen readers (the link already names the title), invisible until hovered.
    const overlay = screen.getByText('2014 • 2h 49m').closest('[aria-hidden="true"]')!;
    expect(overlay.className).toMatch(/opacity-0/);
    expect(overlay.className).toMatch(/group-hover:opacity-100/);
    expect(overlay.className).toMatch(/group-focus-visible:opacity-100/);
    // The progress bar and its room stay visible above the details.
    expect(overlay.className).toMatch(/pb-5/);
    expect(screen.getByRole('progressbar').className).toMatch(/z-10/);
  });

  it('describes series by their number of seasons', () => {
    const base: ShowCard = { type: 'show', id: 1, title: 'Breaking Bad', year: 2008, posterPath: null, backdropPath: null, rating: 9.5, overview: null, genres: ['Crime', 'Drama'], addedAt: 0, seasonCount: 5, episodeCount: 62, watchedCount: 0, favorite: false };
    expect(cardFacts(base)).toBe('2008 • 5 Seasons');
    expect(cardFacts({ ...base, seasonCount: 1 })).toBe('2008 • 1 Season');
    expect(cardFacts({ ...base, seasonCount: 0, year: null })).toBe('');
    expect(cardFacts({ ...movie, runtime: null })).toBe('2014');
  });
});

describe('Artwork', () => {
  it('renders a typographic fallback without artwork', () => {
    render(<Artwork path={null} title="No Poster Film" />);
    expect(screen.getByRole('img', { name: 'No Poster Film' }).textContent).toBe('No Poster Film');
  });
});

describe('a poster that did not come', () => {
  it('is asked once more before the title stands in for it', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<Artwork path="/p.jpg" title="Interstellar" />);
      const first = container.querySelector('img')!;
      fireEvent.error(first);
      // Not given up yet: no picture for a moment, and no title in its place.
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toBe('');
      act(() => void vi.advanceTimersByTime(RETRY_MS));
      const second = container.querySelector('img')!;
      expect(second).not.toBe(first);
      expect(second.getAttribute('src')).toBe('/api/images/w342/p.jpg');
      // Failed again: the title.
      fireEvent.error(second);
      expect(container.querySelector('img')).toBeNull();
      expect(screen.getByRole('img', { name: 'Interstellar' }).textContent).toBe('Interstellar');
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts afresh for another picture', () => {
    const { container, rerender } = render(<Artwork path={null} title="Interstellar" />);
    expect(container.querySelector('img')).toBeNull();
    rerender(<Artwork path="/q.jpg" title="Interstellar" />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/api/images/w342/q.jpg');
  });
});

describe('opening a title from its card', () => {
  it('fetches the page ahead when the card is pressed, and shows what the card showed while it loads', async () => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { DetailLoading } = await import('./DetailHero');
    const { forgetPreviews } = await import('../lib/preview');
    forgetPreviews();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 7 }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const qc = new QueryClient();
      // Nothing known of the title yet: the grey shape.
      const before = render(<MemoryRouter><DetailLoading kind="movie" id={7} /></MemoryRouter>);
      expect(before.container.querySelector('h1')).toBeNull();
      before.unmount();

      const card = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <PosterCard item={movie} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      fireEvent.pointerDown(card.getByRole('link'));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/api/movies/7');
      // The same query as the page asks: it finds the answer there.
      await vi.waitFor(() => expect(qc.getQueryData(['movie', 7])).toEqual({ id: 7 }));
      card.unmount();

      const page = render(<MemoryRouter><DetailLoading kind="movie" id={7} /></MemoryRouter>);
      expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Interstellar');
      expect(page.container.querySelector('img[src="/api/images/w342/p.jpg"]')).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does the same from Continue watching (the show of an episode) and from a catalog card', async () => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { DetailLoading } = await import('./DetailHero');
    const { DiscoverCard } = await import('./Discover');
    const { forgetPreviews } = await import('../lib/preview');
    forgetPreviews();
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const qc = new QueryClient();
      const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
      const item = { type: 'episode' as const, id: 42, title: 'Reacher', subtitle: null, imagePath: '/still.jpg', posterPath: '/reacher.jpg', showId: 9, seasonNumber: 2, episodeNumber: 4, episodeTitle: null, upNext: false, progress: null, percent: 0, updatedAt: 0 };
      const cont = wrap(<ContinueCard item={item} />);
      fireEvent.pointerDown(cont.getAllByRole('link')[0]!);
      expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/api/shows/9');
      cont.unmount();
      const show = render(<MemoryRouter><DetailLoading kind="show" id={9} /></MemoryRouter>);
      expect(show.getByRole('heading', { level: 1 }).textContent).toBe('Reacher');
      show.unmount();

      const result = { mediaType: 'tv' as const, tmdbId: 1399, title: 'Dune: Prophecy', year: 2024, overview: '', posterPath: '/dune.jpg', state: null, inLibrary: false, local: null };
      const card = wrap(<DiscoverCard item={result} onSelect={() => {}} />);
      fireEvent.pointerDown(card.getByRole('button'));
      expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toBe('/api/seerr/tv/1399');
      await vi.waitFor(() => expect(qc.getQueryData(['seerr', 'details', 'tv', 1399])).toEqual({}));
      card.unmount();
      const page = render(<MemoryRouter><DetailLoading kind="request-tv" id={1399} /></MemoryRouter>);
      expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Dune: Prophecy');
      page.unmount();

      // A catalog title that is here opens (and fetches) its own page.
      const here = wrap(<DiscoverCard item={{ ...result, tmdbId: 1, inLibrary: true, local: { type: 'show', id: 3 } }} onSelect={() => {}} />);
      fireEvent.pointerDown(here.getByRole('button'));
      expect(String((fetchMock.mock.calls[2] as unknown[])[0])).toBe('/api/shows/3');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not fetch for a pointer that only passes over the card', async () => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { HOVER_MS } = await import('../lib/prefetch');
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    try {
      const card = render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <PosterCard item={movie} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const link = card.getByRole('link');
      fireEvent.pointerEnter(link);
      vi.advanceTimersByTime(HOVER_MS - 50);
      fireEvent.pointerLeave(link);
      vi.advanceTimersByTime(HOVER_MS * 2);
      expect(fetchMock).not.toHaveBeenCalled();
      // Resting on it: fetched.
      fireEvent.pointerEnter(link);
      vi.advanceTimersByTime(HOVER_MS);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('ContinueCard', () => {
  const episode = { type: 'episode' as const, id: 42, title: 'Reacher', subtitle: 'S2 E4', imagePath: null, posterPath: null, showId: 7, seasonNumber: 2, episodeNumber: 4, episodeTitle: 'A Night at the Motel', upNext: false, progress: { positionSec: 1934, durationSec: 2901 }, percent: 67, updatedAt: 0 };

  it('shows season, episode and position, opens details, and resumes from the saved position', () => {
    render(
      <MemoryRouter>
        <ContinueCard item={episode} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Season 2 · Episode 4 · A Night at the Motel')).toBeTruthy();
    expect(screen.getByText('32:14 / 48:21')).toBeTruthy();
    expect((screen.getByRole('link', { name: 'Reacher, Season 2 · Episode 4: details' }) as HTMLAnchorElement).getAttribute('href')).toBe('/shows/7');
    expect((screen.getByRole('link', { name: 'Resume Reacher, Season 2 · Episode 4' }) as HTMLAnchorElement).getAttribute('href')).toBe('/play/episode/42?t=1934');
  });

  it('offers Play for the next episode, and Start over / Mark as watched / Remove in its menu', async () => {
    const marked: number[] = [];
    const removed: number[] = [];
    const { rerender } = render(
      <MemoryRouter>
        <ContinueCard item={{ ...episode, upNext: true, progress: null, percent: 0, episodeNumber: 5 }} onMarkWatched={(i) => marked.push(i.id)} onDismiss={(i) => removed.push(i.id)} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/^Up next · Season 2 · Episode 5/)).toBeTruthy();
    expect((screen.getByRole('link', { name: /^Play Reacher/ }) as HTMLAnchorElement).getAttribute('href')).toBe('/play/episode/42');
    await userEvent.click(screen.getByRole('button', { name: /^More actions for Reacher/ }));
    // Nothing to start over for an episode that was not started.
    expect(screen.queryByRole('menuitem', { name: 'Start over' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Mark as watched' }));
    expect(marked).toEqual([42]);
    expect(screen.queryByRole('menu')).toBeNull();

    rerender(
      <MemoryRouter>
        <ContinueCard item={episode} onMarkWatched={(i) => marked.push(i.id)} onDismiss={(i) => removed.push(i.id)} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^More actions for Reacher/ }));
    expect((screen.getByRole('menuitem', { name: 'Start over' }) as HTMLAnchorElement).getAttribute('href')).toBe('/play/episode/42?t=0');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^More actions for Reacher/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove from Continue Watching' }));
    expect(removed).toEqual([42]);
  });

  it('shows a movie with its year and links to the movie page', () => {
    render(
      <MemoryRouter>
        <ContinueCard item={{ ...episode, type: 'movie', id: 3, title: 'Dune', subtitle: '2021', showId: null, seasonNumber: null, episodeNumber: null, episodeTitle: null, progress: { positionSec: 3600, durationSec: 9360 }, percent: 38 }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('2021')).toBeTruthy();
    expect((screen.getByRole('link', { name: 'Dune, 2021: details' }) as HTMLAnchorElement).getAttribute('href')).toBe('/movies/3');
    expect(screen.getByText('1:00:00 / 2:36:00')).toBeTruthy();
  });
});

describe('cast row', () => {
  it('has scroll buttons, like the other rows', async () => {
    const { CastRow } = await import('./People');
    const cast = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, name: `Actor ${i + 1}`, profilePath: null, role: `Role ${i + 1}` }));
    render(<CastRow cast={cast} />);
    const scrollBy = vi.fn();
    const row = screen.getByText('Actor 1').closest('.overflow-x-auto') as HTMLElement;
    row.scrollBy = scrollBy;
    await userEvent.click(screen.getByRole('button', { name: 'Scroll Cast right' }));
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
    expect(screen.getByRole('button', { name: 'Scroll Cast left' })).toBeTruthy();
  });
});

describe('dialogs', () => {
  it('keep keyboard focus inside while open', async () => {
    const { Modal } = await import('./Modal');
    render(
      <>
        <button type="button">Behind</button>
        <Modal title="Edit" open onClose={() => undefined}>
          <input aria-label="Name" />
          <button type="button">Save</button>
        </Modal>
      </>,
    );
    // The first field has focus when the dialog opens.
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
    // From the last control Tab goes round to the first, never to the page behind.
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
  });
});

describe('dialogs opened from the top bar', () => {
  it('are drawn on the page itself, not inside the blurred bar that would clip them', async () => {
    const { Modal } = await import('./Modal');
    render(
      <header className="sticky top-0 h-16 backdrop-blur" data-testid="bar">
        <Modal title="Messages" open onClose={() => undefined}>
          <p>Oppenheimer is here now</p>
        </Modal>
      </header>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Messages' });
    expect(screen.getByTestId('bar').contains(dialog)).toBe(false);
    expect(dialog.parentElement).toBe(document.body);
  });
});

describe('dialogs whose fields live in the page', () => {
  it('leave focus where the user is typing when the page re-renders', async () => {
    const { Modal } = await import('./Modal');
    const { useState } = await import('react');
    function Form() {
      const [name, setName] = useState('');
      const [note, setNote] = useState('');
      return (
        <Modal title="Edit" open onClose={() => setName('')}>
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Modal>
      );
    }
    render(<Form />);
    await userEvent.click(screen.getByLabelText('Note'));
    await userEvent.keyboard('hello');
    expect((screen.getByLabelText('Note') as HTMLInputElement).value).toBe('hello');
    expect(document.activeElement).toBe(screen.getByLabelText('Note'));
  });
});

describe('loading placeholders', () => {
  it('show the shape of the page and say that it is loading', async () => {
    const { DetailSkeleton, ShelfSkeleton } = await import('./States');
    render(<><DetailSkeleton /><ShelfSkeleton rows={2} /></>);
    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(2);
  });
});
