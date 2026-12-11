import { describe, expect, it } from 'vitest';
import { canRequest, canRequestTitle, catalogOnly, seasonsToRequest, CATALOG_GENRES, DISCOVER_ROWS, openSeasons, discoverHref, discoverRowFor, discoverPath, discoverTarget, mergePages, requestHint, requestTone, toggleSeason, type SeerrResult } from './discover';

const r = (over: Partial<SeerrResult>): SeerrResult => ({ mediaType: 'movie', tmdbId: 1, title: 'X', year: null, overview: '', posterPath: null, state: null, inLibrary: false, local: null, ...over });

describe('discover', () => {
  it('asks the server for each row, genres included', () => {
    expect(discoverPath(DISCOVER_ROWS[0], 1)).toBe('/api/seerr/discover?row=trending&page=1');
    expect(discoverPath({ row: 'movies', genre: 28, title: 'discover.movieGenre' }, 3)).toBe('/api/seerr/discover?row=movies&genre=28&page=3');
    expect(new Set(DISCOVER_ROWS.map((x) => `${x.row}-${x.genre}`)).size).toBe(DISCOVER_ROWS.length);
  });

  it('opens local details for what is here, and a request page for the rest', () => {
    expect(discoverTarget(r({ local: { type: 'movie', id: 5 } }))).toBe('/movie/5');
    expect(discoverTarget(r({ mediaType: 'tv', local: { type: 'show', id: 9 } }))).toBe('/show/9');
    expect(discoverTarget(r({ mediaType: 'tv', tmdbId: 1399 }))).toBe('/request/tv/1399');
  });

  it('searches outside the library only for what is not here', () => {
    expect(catalogOnly([r({ tmdbId: 1, inLibrary: true, local: { type: 'movie', id: 5 } }), r({ tmdbId: 2 })]).map((x) => x.tmdbId)).toEqual([2]);
    expect(catalogOnly(undefined)).toEqual([]);
  });

  it('shows a title once when it comes back on a later page', () => {
    const merged = mergePages([
      { page: 1, totalPages: 2, results: [r({ tmdbId: 1 }), r({ tmdbId: 2 })] },
      { page: 2, totalPages: 2, results: [r({ tmdbId: 2 }), r({ tmdbId: 2, mediaType: 'tv' })] },
    ]);
    expect(merged.map((x) => `${x.mediaType}${x.tmdbId}`)).toEqual(['movie1', 'movie2', 'tv2']);
  });

  it('only offers a request when it makes sense', () => {
    expect(canRequest(r({}))).toBe(true);
    expect(canRequest(r({ state: 'declined' }))).toBe(true);
    expect(canRequest(r({ state: 'processing' }))).toBe(false);
    expect(canRequest(r({ inLibrary: true }))).toBe(false);
  });

  it('ticks seasons, with all of them meaning "all"', () => {
    // Nothing is ticked beforehand; a tap ticks or unticks one season.
    expect(toggleSeason([], 3, true)).toEqual([3]);
    expect(toggleSeason([1, 2], 3, true)).toEqual([1, 2, 3]);
    expect(toggleSeason([1], 1, false)).toEqual([]);
    // Sent with the request: exactly what is ticked (open seasons only), or the whole show when all are.
    expect(seasonsToRequest([], [2, 3])).toEqual([]);
    expect(seasonsToRequest([3, 1], [2, 3])).toEqual([3]);
    expect(seasonsToRequest([3, 2], [2, 3])).toBeNull();
  });

  it('requests only the seasons of a show still open', () => {
    const show = { mediaType: 'tv' as const, inLibrary: false, state: 'partiallyAvailable' as const, seasons: [{ seasonNumber: 1, episodeCount: 8, state: 'available' as const }, { seasonNumber: 2, episodeCount: 8, state: 'declined' as const }, { seasonNumber: 3, episodeCount: 8, state: null }] };
    expect(openSeasons(show)).toEqual([2, 3]);
    expect(canRequestTitle(show)).toBe(true);
    expect(canRequestTitle({ ...show, seasons: show.seasons.map((s) => ({ ...s, state: 'processing' as const })) })).toBe(false);
    // A movie, or a server that does not tell seasons apart: the title as a whole.
    expect(canRequestTitle({ mediaType: 'movie', inLibrary: false, state: 'processing', seasons: [] })).toBe(false);
    expect(canRequestTitle({ mediaType: 'tv', inLibrary: false, state: null, seasons: [] })).toBe(true);
  });

  it('keeps the other seasons of a show requestable when one season is here', () => {
    // The server marks the seasons it has as available; the show itself counts as in the library.
    const show = { mediaType: 'tv' as const, inLibrary: true, state: null, seasons: [{ seasonNumber: 1, episodeCount: 8, state: 'available' as const }, { seasonNumber: 2, episodeCount: 8, state: null }] };
    expect(openSeasons(show)).toEqual([2]);
    expect(canRequestTitle(show)).toBe(true);
    expect(canRequestTitle({ ...show, seasons: [show.seasons[0]] })).toBe(false);
    // A movie that is here stays here.
    expect(canRequestTitle({ mediaType: 'movie', inLibrary: true, state: null, seasons: [] })).toBe(false);
  });
});

describe('the colour of a request on a poster', () => {
  it('is the same as on the website', () => {
    expect(requestTone('requested')).toBe('muted');
    expect(requestTone('approved')).toBe('accent');
    expect(requestTone('processing')).toBe('accent');
    expect(requestTone('partiallyAvailable')).toBe('ok');
    expect(requestTone('declined')).toBe('danger');
    expect(requestTone('failed')).toBe('danger');
  });
});

describe('"See all" for a catalog row', () => {
  it('opens every row on its own screen and finds the row back from its parameters', () => {
    for (const spec of DISCOVER_ROWS) {
      const [path, qs] = discoverHref(spec).split('?');
      const genre = qs ? new URLSearchParams(qs).get('genre') ?? undefined : undefined;
      expect(discoverRowFor(path!.split('/')[2], genre)).toBe(spec);
    }
    expect(discoverHref({ row: 'trending' })).toBe('/discover/trending');
    expect(discoverHref({ row: 'movies', genre: 28 })).toBe('/discover/movies?genre=28');
    expect(discoverRowFor('nope', undefined)).toBeNull();
    expect(discoverRowFor('movies', '99999')).toBeNull();
  });
});

describe('requestHint', () => {
  it('names Seerr, or the service Vidalune sends it to and whether an administrator approves first', () => {
    expect(requestHint(undefined, 'movie').key).toBe('request.requestHint');
    expect(requestHint({ enabled: true }, 'movie').key).toBe('request.requestHint');
    const mixed = { enabled: true, via: { movie: 'seerr' as const, tv: 'vidalune' as const }, instant: false };
    expect(requestHint(mixed, 'movie').key).toBe('request.requestHint');
    expect(requestHint(mixed, 'tv')).toEqual({ key: 'request.viaApprove', params: { service: 'Sonarr' } });
    expect(requestHint({ ...mixed, via: { movie: 'vidalune', tv: 'vidalune' }, instant: true }, 'movie')).toEqual({ key: 'request.viaInstant', params: { service: 'Radarr' } });
  });
});

describe('catalog genres', () => {
  const ids = (row: 'movies' | 'tv') => CATALOG_GENRES.filter((g) => g.row === row).map((g) => g.genre!).sort((a, b) => a - b);

  it('has every TMDB genre except talk shows and news, as on the website', () => {
    expect(ids('movies')).toEqual([12, 14, 16, 18, 27, 28, 35, 36, 37, 53, 80, 99, 878, 9648, 10402, 10749, 10751, 10752, 10770]);
    expect(ids('tv')).toEqual([16, 18, 35, 37, 80, 99, 9648, 10751, 10759, 10762, 10764, 10765, 10766, 10768]);
  });

  it('puts a few more genres on the home screen, all from the catalog list', () => {
    const rows = DISCOVER_ROWS.filter((r) => r.genre);
    for (const [row, genre] of [['movies', 12], ['movies', 80], ['movies', 10749], ['tv', 99], ['tv', 16]] as const) {
      expect(rows.some((r) => r.row === row && r.genre === genre)).toBe(true);
    }
    for (const r of rows) expect(CATALOG_GENRES.some((g) => g.row === r.row && g.genre === r.genre && g.genreName === r.genreName)).toBe(true);
  });
});
