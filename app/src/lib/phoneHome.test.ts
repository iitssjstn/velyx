import { describe, expect, it } from 'vitest';
import { HOME_CHIPS, genreHref, homeChips, genreParam, phoneHero, tabShown, timeLeft } from './phoneHome';
import { translator } from './i18n';
import type { ContinueItem, HomeData, MovieCard, ShowCard } from './types';

const t = translator('nl');
const movie = (over: Partial<MovieCard> = {}): MovieCard => ({ type: 'movie', id: 1, title: 'Sintel', year: 2010, posterPath: '/p.jpg', backdropPath: '/b.jpg', rating: null, runtime: 15, genres: ['Avontuur', 'Fantasy', 'Animatie'], progress: null, ...over });
const show = (over: Partial<ShowCard> = {}): ShowCard => ({ type: 'show', id: 9, title: 'Mind Lab', year: 2024, posterPath: '/s.jpg', backdropPath: null, rating: null, seasonCount: 1, episodeCount: 6, watchedCount: 0, ...over });
const episode = (over: Partial<ContinueItem> = {}): ContinueItem => ({ type: 'episode', id: 77, title: 'Mind Lab', subtitle: null, imagePath: '/still.jpg', posterPath: '/s.jpg', showId: 9, seasonNumber: 1, episodeNumber: 3, episodeTitle: 'Echo', upNext: false, progress: { positionSec: 600, durationSec: 2460 }, percent: 24, ...over });
const home = (over: Partial<HomeData> = {}): HomeData => ({ continueWatching: [], recentlyAdded: [], watchlist: [], favorites: [], movies: [], shows: [], counts: { movies: 0, shows: 0, libraries: 1 }, ...over });

describe('Home on a phone', () => {
  it('has four tabs on a phone; a TV keeps its bar as it was', () => {
    expect(['home', 'search', 'mylist', 'account', 'admin'].filter((n) => tabShown(n, false))).toEqual(['home', 'search', 'mylist', 'account']);
    // Admin is a row under Account for administrators, not a tab.
    expect(tabShown('admin', true)).toBe(false);
    for (const n of ['movies', 'shows', 'genres']) expect(tabShown(n, false)).toBe(false);
    for (const n of ['movies', 'shows', 'genres', 'home', 'search']) expect(tabShown(n, true)).toBe(true);
    expect(tabShown('mylist', true)).toBe(false);
    expect(HOME_CHIPS.map((c) => c.href)).toEqual(['/shows', '/movies', '/genres', '/collections']);
  });

  it('puts where you left off in the big card, with the show on the watchlist button', () => {
    const h = phoneHero(home({ continueWatching: [episode()], watchlist: [show()] }), t)!;
    expect(h).toMatchObject({ kicker: 'Ga verder waar je gebleven was', title: 'Mind Lab', art: '/s.jpg', percent: 24, play: '/play/episode/77?resume=1', details: '/show/9', saved: { kind: 'show', id: 9, active: true } });
    expect(h.facts).toContain('S1 E3');
  });

  it('otherwise shows the newest title: a movie plays, a show opens its page', () => {
    const m = phoneHero(home({ recentlyAdded: [movie()] }), t)!;
    expect(m).toMatchObject({ kicker: 'Nieuw op je server', play: '/play/movie/1', details: '/movie/1', saved: { kind: 'movie', id: 1, active: false } });
    expect(m.facts).toBe('Film · Avontuur · Fantasy · 2010');
    expect(phoneHero(home({ recentlyAdded: [show()] }), t)).toMatchObject({ play: '/show/9', details: '/show/9' });
    expect(phoneHero(home(), t)).toBeNull();
  });

  it('says how many minutes are left', () => {
    expect(timeLeft(episode(), t)).toBe('nog 31 min');
    expect(timeLeft(episode({ progress: null }), t)).toBeNull();
    expect(timeLeft(episode({ progress: { positionSec: 2450, durationSec: 2460 } }), t)).toBe('nog 1 min');
  });
});

describe('genres menu', () => {
  it('opens the genre page on one genre of the library', () => {
    expect(genreHref('shows', 18)).toBe('/genres?scope=library&kind=shows&genre=18');
    expect(genreParam('18')).toBe(18);
    expect(genreParam(undefined)).toBeNull();
    expect(genreParam('abc')).toBeNull();
    expect(genreParam('0')).toBeNull();
    expect(genreParam('1.5')).toBeNull();
  });
});

describe('music on Home', () => {
  it('a Music button after Genres only when the server has music for this viewer', () => {
    expect(homeChips(false).map((c) => c.key)).toEqual(['shows', 'movies', 'genres', 'collections']);
    expect(homeChips(true).map((c) => c.href)).toEqual(['/shows', '/movies', '/genres', '/music', '/collections']);
  });
});
