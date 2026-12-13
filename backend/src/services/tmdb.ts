import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import { fromContentRatings, fromReleaseDates, type CountryRating } from './ratings.js';
import type { TmdbTranslations } from './localize.js';

const log = createLogger('tmdb');
const API_BASE = 'https://api.themoviedb.org/3';

export class TmdbError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'TmdbError';
  }
}

export interface TmdbSearchResult {
  id: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterPath: string | null;
  popularity: number;
}

export interface TmdbGenre {
  id: number;
  name: string;
}
export interface TmdbCast {
  id: number;
  name: string;
  character: string | null;
  profile_path: string | null;
  order?: number;
}
export interface TmdbCrew {
  id: number;
  name: string;
  job: string;
  profile_path: string | null;
}

export interface TmdbMovieDetails {
  id: number;
  title: string;
  original_title?: string;
  overview?: string;
  tagline?: string;
  runtime?: number | null;
  release_date?: string;
  vote_average?: number;
  vote_count?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  imdb_id?: string | null;
  genres?: TmdbGenre[];
  credits?: { cast?: TmdbCast[]; crew?: TmdbCrew[] };
  external_ids?: { imdb_id?: string | null };
  belongs_to_collection?: { id: number; name: string; poster_path?: string | null; backdrop_path?: string | null } | null;
  translations?: TmdbTranslations;
}

export interface TmdbTvDetails {
  id: number;
  name: string;
  original_name?: string;
  original_language?: string;
  origin_country?: string[];
  overview?: string;
  first_air_date?: string;
  status?: string;
  next_episode_to_air?: { air_date?: string | null; season_number?: number; episode_number?: number; name?: string } | null;
  last_episode_to_air?: { air_date?: string | null; season_number?: number; episode_number?: number } | null;
  vote_average?: number;
  vote_count?: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
  genres?: TmdbGenre[];
  networks?: { name: string }[];
  episode_run_time?: number[];
  credits?: { cast?: TmdbCast[]; crew?: TmdbCrew[] };
  external_ids?: { imdb_id?: string | null; tvdb_id?: number | null };
  seasons?: { season_number: number; name?: string; overview?: string; air_date?: string; poster_path?: string | null }[];
  translations?: TmdbTranslations;
}

export interface TmdbSeasonDetails {
  season_number: number;
  name?: string;
  overview?: string;
  air_date?: string;
  poster_path?: string | null;
  episodes?: {
    episode_number: number;
    season_number: number;
    name?: string;
    overview?: string;
    air_date?: string;
    runtime?: number | null;
    vote_average?: number;
    still_path?: string | null;
  }[];
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Metadata through vidalune.com (its own TMDB key), for a server linked to a Vidalune account. */
export interface VidaluneTmdb {
  tmdbAvailable(): boolean;
  tmdb(path: string, params: Record<string, string>): Promise<{ status: number; data: unknown }>;
}

export interface TmdbClientOptions {
  getApiKey: () => string;
  /** Used when there is no key of its own. */
  vidalune?: VidaluneTmdb;
  getLanguage: () => string;
  getIncludeAdult?: () => boolean;
  fetchImpl?: FetchLike;
  minIntervalMs?: number;
}

function yearOf(date: string | undefined | null): number | null {
  if (!date) return null;
  const y = Number.parseInt(date.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
}

export class TmdbClient {
  private readonly fetchImpl: FetchLike;
  private chain: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(private readonly opts: TmdbClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((i, init) => fetch(i, init));
  }

  get configured(): boolean {
    return this.via !== null;
  }

  /** Where metadata comes from: its own key first, else vidalune.com (when linked), else nowhere. */
  get via(): 'own' | 'vidalune' | null {
    if (this.opts.getApiKey().length > 0) return 'own';
    return this.opts.vidalune?.tmdbAvailable() ? 'vidalune' : null;
  }

  /** Requests are serialized and spaced out so we stay well below TMDB's rate limits. */
  private schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = async () => {
      const wait = (this.opts.minIntervalMs ?? 40) - (Date.now() - this.lastRequestAt);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastRequestAt = Date.now();
      return fn();
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async request<T>(pathname: string, params: Record<string, string | number | undefined> = {}, apiKeyOverride?: string): Promise<T> {
    const key = apiKeyOverride ?? this.opts.getApiKey();
    if (!key && this.opts.vidalune?.tmdbAvailable()) return this.throughVidalune<T>(pathname, params);
    if (!key) throw new TmdbError('TMDB API key is not configured', null);
    const url = new URL(API_BASE + pathname);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { Accept: 'application/json' };
    // v4 "API Read Access Tokens" are JWTs; v3 keys are 32-char hex strings.
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    else url.searchParams.set('api_key', key);

    for (let attempt = 0; attempt < 4; attempt++) {
      let res: Response;
      try {
        res = await this.schedule(() => this.fetchImpl(url.toString(), { headers, signal: AbortSignal.timeout(15000) }));
      } catch (err) {
        if (attempt === 3) throw new TmdbError(`TMDB unreachable: ${(err as Error).message}`, null);
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after')) || attempt + 1;
        if (attempt === 3) throw new TmdbError(`TMDB returned ${res.status}`, res.status);
        log.debug(`TMDB ${res.status}, retrying in ${retryAfter}s`);
        await new Promise((r) => setTimeout(r, Math.min(retryAfter, 10) * 1000));
        continue;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { status_message?: string };
        throw new TmdbError(body.status_message ?? `TMDB returned ${res.status}`, res.status);
      }
      return (await res.json()) as T;
    }
    throw new TmdbError('TMDB request failed', null);
  }

  /**
   * The same question through vidalune.com, which asks TMDB with its key (and reuses answers other
   * servers got). Its answer is TMDB's own, so everything after this works the same.
   */
  private async throughVidalune<T>(pathname: string, params: Record<string, string | number | undefined>): Promise<T> {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') clean[k] = String(v);
    for (let attempt = 0; attempt < 4; attempt++) {
      let answer: { status: number; data: unknown };
      try {
        answer = await this.schedule(() => this.opts.vidalune!.tmdb(pathname, clean));
      } catch (err) {
        const status = err instanceof HttpError ? err.statusCode : null;
        // Too many questions, or vidalune.com or TMDB briefly away: wait a little and ask again.
        if ((status === 429 || status === 502) && attempt < 3) {
          await new Promise((r) => setTimeout(r, (status === 429 ? 5000 : 1000) * (attempt + 1)));
          continue;
        }
        throw new TmdbError(`Metadata through Vidalune: ${(err as Error).message}`, status);
      }
      if (answer.status !== 200) {
        const body = answer.data as { status_message?: string } | null;
        throw new TmdbError(body?.status_message ?? `TMDB returned ${answer.status}`, answer.status);
      }
      return answer.data as T;
    }
    throw new TmdbError('Metadata through Vidalune failed', null);
  }

  async validateKey(key: string): Promise<boolean> {
    try {
      await this.request('/configuration', {}, key);
      return true;
    } catch (err) {
      if (err instanceof TmdbError && (err.status === 401 || err.status === 403)) return false;
      throw err;
    }
  }

  async searchMovies(query: string, year?: number | null): Promise<TmdbSearchResult[]> {
    const data = await this.request<{ results: Array<Record<string, unknown>> }>('/search/movie', {
      query,
      year: year ?? undefined,
      include_adult: this.opts.getIncludeAdult?.() ? 'true' : 'false',
      language: this.opts.getLanguage(),
    });
    return (data.results ?? []).map((r) => ({
      id: r.id as number,
      title: (r.title as string) ?? '',
      originalTitle: (r.original_title as string) ?? null,
      year: yearOf(r.release_date as string),
      overview: (r.overview as string) || null,
      posterPath: (r.poster_path as string) ?? null,
      popularity: (r.popularity as number) ?? 0,
    }));
  }

  async searchShows(query: string, year?: number | null): Promise<TmdbSearchResult[]> {
    const data = await this.request<{ results: Array<Record<string, unknown>> }>('/search/tv', {
      query,
      first_air_date_year: year ?? undefined,
      include_adult: this.opts.getIncludeAdult?.() ? 'true' : 'false',
      language: this.opts.getLanguage(),
    });
    return (data.results ?? []).map((r) => ({
      id: r.id as number,
      title: (r.name as string) ?? '',
      originalTitle: (r.original_name as string) ?? null,
      year: yearOf(r.first_air_date as string),
      overview: (r.overview as string) || null,
      posterPath: (r.poster_path as string) ?? null,
      popularity: (r.popularity as number) ?? 0,
    }));
  }

  movie(id: number): Promise<TmdbMovieDetails> {
    return this.request(`/movie/${id}`, { append_to_response: 'credits,external_ids,translations', language: this.opts.getLanguage() });
  }

  show(id: number): Promise<TmdbTvDetails> {
    return this.request(`/tv/${id}`, { append_to_response: 'credits,external_ids,translations', language: this.opts.getLanguage() });
  }

  /** A season; `language` overrides the metadata language (its episodes in another interface language). */
  season(showId: number, seasonNumber: number, language?: string): Promise<TmdbSeasonDetails> {
    return this.request(`/tv/${showId}/season/${seasonNumber}`, { language: language ?? this.opts.getLanguage() });
  }

  /** Every country's age rating of a movie (`release_dates`) or show (`content_ratings`). */
  async ratings(kind: 'movie' | 'tv', id: number): Promise<CountryRating[]> {
    return kind === 'movie' ? fromReleaseDates(await this.request(`/movie/${id}/release_dates`, {})) : fromContentRatings(await this.request(`/tv/${id}/content_ratings`, {}));
  }

  /** Only a movie's or show's translations (for items matched before translations were kept). */
  translations(kind: 'movie' | 'tv', id: number): Promise<TmdbTranslations> {
    return this.request(`/${kind}/${id}/translations`, {});
  }

  /** A person, with their social accounts and every movie and show they played in or made. */
  person(id: number, language?: string): Promise<TmdbPerson> {
    return this.request(`/person/${id}`, { append_to_response: 'external_ids,combined_credits', language: language ?? this.opts.getLanguage() });
  }

  /** The best trailer of a movie or show on YouTube, in the metadata language or else English. */
  async trailer(kind: 'movie' | 'tv', id: number): Promise<TmdbTrailer | null> {
    const lang = this.opts.getLanguage();
    const base = lang.split('-')[0]!.toLowerCase();
    const r = await this.request<{ results?: TmdbVideo[] }>(`/${kind}/${id}/videos`, { language: lang, include_video_language: [...new Set([base, 'en'])].join(',') + ',null' });
    return pickTrailer(r.results ?? [], base);
  }

  /** Any other question Vidalune asks TMDB (the catalog: trending, discover, search, recommendations). */
  ask<T>(pathname: string, params: Record<string, string | number | undefined>): Promise<T> {
    return this.request<T>(pathname, params);
  }

  /** The metadata language setting ("en-US"). */
  language(): string {
    return this.opts.getLanguage();
  }
}

export interface TmdbPersonCredit {
  id: number;
  media_type: 'movie' | 'tv';
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  character?: string | null;
  job?: string | null;
  genre_ids?: number[];
  episode_count?: number;
  popularity?: number;
}

export interface TmdbPerson {
  id: number;
  name: string;
  biography?: string;
  birthday?: string | null;
  deathday?: string | null;
  place_of_birth?: string | null;
  profile_path?: string | null;
  known_for_department?: string | null;
  external_ids?: { imdb_id?: string | null; instagram_id?: string | null; twitter_id?: string | null; tiktok_id?: string | null; facebook_id?: string | null; youtube_id?: string | null };
  combined_credits?: { cast?: TmdbPersonCredit[]; crew?: TmdbPersonCredit[] };
}

export interface TmdbVideo {
  key?: string;
  name?: string;
  site?: string;
  type?: string;
  official?: boolean;
  iso_639_1?: string | null;
  size?: number;
  published_at?: string;
}

export interface TmdbTrailer {
  /** The YouTube video id. */
  key: string;
  name: string;
}

/**
 * The trailer to show: YouTube only (played without cookies), a trailer before a teaser, the
 * viewer's language before English, official before fan-made, then the sharpest and newest.
 */
export function pickTrailer(videos: TmdbVideo[], language: string): TmdbTrailer | null {
  const usable = videos.filter((v) => v.site === 'YouTube' && typeof v.key === 'string' && /^[\w-]{6,20}$/.test(v.key) && (v.type === 'Trailer' || v.type === 'Teaser'));
  const score = (v: TmdbVideo) => [v.type === 'Trailer' ? 1 : 0, v.iso_639_1 === language ? 2 : v.iso_639_1 === 'en' ? 1 : 0, v.official ? 1 : 0, v.size ?? 0, Date.parse(v.published_at ?? '') || 0];
  const best = usable.sort((a, b) => {
    const x = score(a);
    const y = score(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]! - x[i]!;
    return 0;
  })[0];
  return best ? { key: best.key!, name: best.name ?? '' } : null;
}

export { yearOf };
