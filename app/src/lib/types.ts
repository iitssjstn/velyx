/** The parts of the Vidalune API the app uses (same shapes as the website's). */

import type { CollectionRef, MatchInfo } from './adminItem';

export interface User {
  id: number;
  username: string;
  displayName: string | null;
  role: 'admin' | 'user';
  language: 'en' | 'nl';
  avatarUrl: string | null;
  /** Who is watching on this account (from /api/auth/me). */
  profile?: Profile | null;
}

/** A profile of an account: its own progress, lists and preferences. */
export interface Profile {
  id: number;
  name: string;
  color: string;
  /** A kids profile: titles rated for this age or younger. */
  maxAge: number | null;
  hasPin: boolean;
  main: boolean;
  avatarUrl: string | null;
  /** How many profiles the account has (only on the current one). */
  count?: number;
}

export interface ProfileList {
  current: number;
  canManage: boolean;
  max: number;
  colors: string[];
  ages: number[];
  profiles: Profile[];
  /** Profiles a kids profile could switch to (fewer limits, no PIN). */
  needPin?: number[];
}

export interface Progress {
  positionSec: number;
  durationSec: number;
  completed: boolean;
}

export interface MovieCard {
  type: 'movie';
  id: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  runtime: number | null;
  /** In the viewer's language (older servers: missing). */
  overview?: string | null;
  /** Up to two genres (older servers: missing). */
  genres?: string[];
  /** When it came on the server (older servers: missing). */
  addedAt?: number;
  progress: Progress | null;
}

export interface ShowCard {
  type: 'show';
  id: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  overview?: string | null;
  genres?: string[];
  /** When the newest episode came, and when the series itself came (older servers: missing). */
  addedAt?: number;
  showAddedAt?: number;
  /** When the next episode airs (YYYY-MM-DD); null or missing when none is planned. */
  nextAirDate?: string | null;
  seasonCount: number;
  episodeCount: number;
  watchedCount: number;
}

export type Card = MovieCard | ShowCard;

export interface ContinueItem {
  type: 'movie' | 'episode';
  id: number;
  title: string;
  subtitle: string | null;
  imagePath: string | null;
  posterPath: string | null;
  showId: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeTitle: string | null;
  upNext: boolean;
  progress: { positionSec: number; durationSec: number } | null;
  /** 0–100. */
  percent: number;
}

export interface HomeData {
  /** Where the viewer left off, for the big title at the top (older servers: missing). */
  hero?: ContinueItem | null;
  continueWatching: ContinueItem[];
  recentlyAdded: Card[];
  watchlist: Card[];
  favorites: Card[];
  movies: MovieCard[];
  shows: ShowCard[];
  counts: { movies: number; shows: number; libraries: number };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Person {
  id?: number;
  /** TMDB id: opens the person page. */
  tmdbId?: number | null;
  name: string;
  role: string | null;
  profilePath?: string | null;
}

export interface MovieDetail {
  id: number;
  type: 'movie';
  title: string;
  /** TMDB id (null when not recognised); asks Seerr whether it is being fetched again. */
  tmdbId?: number | null;
  /** How it was recognised, and the collections it is in (for the administrator's menu). */
  match?: MatchInfo;
  collections?: CollectionRef[];
  year: number | null;
  overview: string | null;
  tagline: string | null;
  runtime: number | null;
  rating: number | null;
  /** Age the rating means (0 = all ages); absent from older servers. */
  minAge?: number | null;
  director: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  genres: { id: number; name: string }[];
  cast: Person[];
  crew?: Person[];
  originalTitle?: string | null;
  files: { id: number; durationSec: number | null; width: number | null; height: number | null; videoCodec?: string | null; videoRange?: string | null; probeError?: string | null }[];
  progress: Progress | null;
  favorite: boolean;
  watchlist: boolean;
}

export interface SeasonSummary {
  /** Null for a season that is only announced (nothing of it is here yet). */
  id: number | null;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  watchedCount: number;
  /** When it started or starts (YYYY-MM-DD). */
  airDate?: string | null;
  announced?: boolean;
  /** Episodes TMDB lists that are not here yet, and all it lists with them. */
  missingCount?: number;
  totalCount?: number;
}

export interface ShowDetail {
  id: number;
  type: 'show';
  title: string;
  year: number | null;
  overview: string | null;
  /** When the next episode airs (YYYY-MM-DD); null or missing when none is planned. */
  nextAirDate?: string | null;
  /** The next episode to air, from TMDB. */
  nextEpisode?: { seasonNumber: number; episodeNumber: number; title: string | null; airDate: string | null } | null;
  network: string | null;
  rating: number | null;
  /** Age the rating means (0 = all ages); absent from older servers. */
  minAge?: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbId?: number | null;
  match?: MatchInfo;
  collections?: CollectionRef[];
  genres: { id: number; name: string }[];
  cast?: Person[];
  crew?: Person[];
  originalTitle?: string | null;
  seasons: SeasonSummary[];
  episodeCount: number;
  watchedCount: number;
  favorite: boolean;
  watchlist: boolean;
  upNext: { id: number; seasonNumber: number; episodeNumber: number; title: string | null; progress: Progress | null } | null;
}

export interface EpisodeSummary {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  runtime: number | null;
  stillPath: string | null;
  durationSec: number | null;
  progress: Progress | null;
  /** Its file on the server (null when the episode is known but not here). */
  fileId?: number | null;
  /** Its only file is empty or damaged, so it cannot play. */
  unreadable?: boolean;
}

/** An episode TMDB lists that is not on the server yet. */
export interface UpcomingEpisode {
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
}

export interface SeasonDetail {
  /** Null for a season that is only announced. */
  id: number | null;
  seasonNumber: number;
  name: string | null;
  episodes: EpisodeSummary[];
  upcoming?: UpcomingEpisode[];
}

export interface SearchResults {
  query: string;
  movies: MovieCard[];
  shows: ShowCard[];
  episodes: {
    id: number;
    showId: number;
    showTitle: string;
    seasonNumber: number;
    episodeNumber: number;
    title: string | null;
    stillPath: string | null;
    progress: Progress | null;
  }[];
}
