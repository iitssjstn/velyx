import type { Download } from './download';
import type { MessageKey } from './i18n';

export type RequestState = 'requested' | 'approved' | 'processing' | 'partiallyAvailable' | 'available' | 'declined' | 'failed';

/** The colour of a request's label on a poster, the same as on the website. */
export function requestTone(state: RequestState): 'muted' | 'accent' | 'ok' | 'danger' {
  if (state === 'approved' || state === 'processing') return 'accent';
  if (state === 'partiallyAvailable' || state === 'available') return 'ok';
  if (state === 'declined' || state === 'failed') return 'danger';
  return 'muted';
}

/** A movie or show from Seerr, and whether (and where) it is on this server already. */
export interface SeerrResult {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  year: number | null;
  overview: string;
  posterPath: string | null;
  state: RequestState | null;
  inLibrary: boolean;
  local: { type: 'movie' | 'show'; id: number } | null;
}

export interface SeerrDetails extends SeerrResult {
  genres: string[];
  runtime: number | null;
  /** Each season, with where it stands when it was requested before (older servers: no state). */
  seasons: Array<{ seasonNumber: number; episodeCount: number; state?: RequestState | null }>;
  backdropPath?: string | null;
  tagline?: string | null;
  rating?: number | null;
  cast?: Array<{ id: number; name: string; character: string | null; profilePath: string | null }>;
  /** How far fetching it is (null: nothing is being fetched; absent from an older server). */
  download?: Download | null;
}

export interface DiscoverPage {
  page: number;
  totalPages: number;
  results: SeerrResult[];
}

export interface DiscoverRow {
  row: 'trending' | 'movies' | 'tv' | 'upcomingMovies' | 'upcomingTv';
  /** A TMDB genre id. */
  genre?: number;
  title: MessageKey;
  genreName?: MessageKey;
}

/** The catalog rows under the library on the home screen (the same as on the website). */
export const DISCOVER_ROWS: DiscoverRow[] = [
  { row: 'trending', title: 'discover.trending' },
  { row: 'movies', title: 'discover.popularMovies' },
  { row: 'tv', title: 'discover.popularShows' },
  { row: 'movies', genre: 28, title: 'discover.movieGenre', genreName: 'discover.genre.action' },
  { row: 'movies', genre: 35, title: 'discover.movieGenre', genreName: 'discover.genre.comedy' },
  { row: 'tv', genre: 80, title: 'discover.showGenre', genreName: 'discover.genre.crime' },
  { row: 'movies', genre: 18, title: 'discover.movieGenre', genreName: 'discover.genre.drama' },
  { row: 'movies', genre: 878, title: 'discover.movieGenre', genreName: 'discover.genre.scifi' },
  { row: 'tv', genre: 18, title: 'discover.showGenre', genreName: 'discover.genre.drama' },
  { row: 'movies', genre: 16, title: 'discover.movieGenre', genreName: 'discover.genre.animation' },
  { row: 'movies', genre: 10751, title: 'discover.movieGenre', genreName: 'discover.genre.family' },
  { row: 'tv', genre: 35, title: 'discover.showGenre', genreName: 'discover.genre.comedy' },
  { row: 'movies', genre: 53, title: 'discover.movieGenre', genreName: 'discover.genre.thriller' },
  { row: 'movies', genre: 27, title: 'discover.movieGenre', genreName: 'discover.genre.horror' },
  { row: 'tv', genre: 10765, title: 'discover.showGenre', genreName: 'discover.genre.fantasy' },
  { row: 'upcomingMovies', title: 'discover.upcomingMovies' },
  { row: 'upcomingTv', title: 'discover.upcomingShows' },
];

export function discoverPath(row: DiscoverRow, page: number): string {
  return `/api/seerr/discover?row=${row.row}${row.genre ? `&genre=${row.genre}` : ''}&page=${page}`;
}

/** All pages of a row as one list: a title that comes back on a later page is shown once. */
export function mergePages(pages: DiscoverPage[]): SeerrResult[] {
  const seen = new Set<string>();
  return pages
    .flatMap((p) => p.results)
    .filter((r) => {
      const k = `${r.mediaType}-${r.tmdbId}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** Where tapping a Seerr title goes: local media details when available, otherwise its request page. */
export function discoverTarget(item: Pick<SeerrResult, 'mediaType' | 'tmdbId' | 'local'>): string {
  if (!item.local) return `/request/${item.mediaType}/${item.tmdbId}`;
  return item.local.type === 'movie' ? `/movie/${item.local.id}` : `/show/${item.local.id}`;
}

/** Whether a title can be requested: not here, and not requested already (or turned down / failed). */
export function canRequest(item: Pick<SeerrResult, 'inLibrary' | 'state'>): boolean {
  return !item.inLibrary && (!item.state || item.state === 'declined' || item.state === 'failed');
}

/** The seasons of a show that can still be requested (never asked for, or turned down / failed). */
export function openSeasons(d: Pick<SeerrDetails, 'seasons'>): number[] {
  return d.seasons.filter((s) => !s.state || s.state === 'declined' || s.state === 'failed').map((s) => s.seasonNumber);
}

/**
 * Whether a title can be requested: a movie as a whole; a show while some season is still open. A
 * show with a season on the server stays requestable for the other seasons (the server marks the
 * ones it has as available).
 */
export function canRequestTitle(d: Pick<SeerrDetails, 'mediaType' | 'inLibrary' | 'state' | 'seasons'>): boolean {
  if (d.mediaType === 'movie' || d.seasons.length === 0) return canRequest(d);
  return openSeasons(d).length > 0;
}

/** The seasons ticked after one tap (nothing is ticked beforehand). */
export function toggleSeason(chosen: number[], season: number, on: boolean): number[] {
  return on ? [...new Set([...chosen, season])] : chosen.filter((n) => n !== season);
}

/**
 * The seasons to send with a request, from the ones ticked (nothing is ticked beforehand). Only open
 * seasons count; every open season ticked means the whole show (null: Seerr requests "all").
 */
export function seasonsToRequest(chosen: number[], all: number[]): number[] | null {
  const picked = [...new Set(chosen.filter((n) => all.includes(n)))].sort((a, b) => a - b);
  return all.length > 0 && picked.length === all.length ? null : picked;
}

/** Search results from Seerr that are not in the library (those are already among the library's own results). */
export function catalogOnly(results: SeerrResult[] | undefined): SeerrResult[] {
  return (results ?? []).filter((r) => !r.inLibrary);
}

/** The screen with all of a catalog row ("See all"). */
export function discoverHref(spec: Pick<DiscoverRow, 'row' | 'genre'>): string {
  return `/discover/${spec.row}${spec.genre ? `?genre=${spec.genre}` : ''}`;
}

/** The row a "See all" screen shows, from its parameters; null for one that does not exist. */
export function discoverRowFor(row: string | undefined, genre: string | undefined): DiscoverRow | null {
  const g = genre ? Number(genre) : undefined;
  return DISCOVER_ROWS.find((r) => r.row === row && r.genre === g) ?? null;
}

/** Whether requests are on for this person, who takes each kind, and whether theirs go out without approval. */
export interface RequestStatus {
  enabled: boolean;
  /** Absent from an older server. */
  via?: { movie: 'seerr' | 'vidalune' | null; tv: 'seerr' | 'vidalune' | null };
  instant?: boolean;
}

/** Where a request goes, as a text key and its values: Seerr, or Radarr/Sonarr through Vidalune. */
export function requestHint(status: RequestStatus | undefined, mediaType: 'movie' | 'tv'): { key: 'request.requestHint' | 'request.viaApprove' | 'request.viaInstant'; params: { service?: string } } {
  if (status?.via?.[mediaType] !== 'vidalune') return { key: 'request.requestHint', params: {} };
  const service = mediaType === 'movie' ? 'Radarr' : 'Sonarr';
  return { key: status.instant ? 'request.viaInstant' : 'request.viaApprove', params: { service } };
}
