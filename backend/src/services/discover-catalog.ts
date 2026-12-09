import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import { MAX_PAGES, type DiscoverRow, type RequestState, type SeerrDetails, type SeerrPage, type SeerrRecord, type SeerrResult, type SeerrService } from './seerr.js';
import { TmdbError, type TmdbClient } from './tmdb.js';

const log = createLogger('catalog');
/** How long a page of the catalog (a row, a search, recommendations) is kept before TMDB is asked again. */
const PAGE_FRESH_MS = 30 * 60_000;
/** How long a title's details are kept. */
const DETAILS_FRESH_MS = 10 * 60_000;

type Raw = Record<string, unknown>;

const yearOf = (d: unknown) => (typeof d === 'string' && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
/** TMDB's language for the interface language of the viewer. */
const tmdbLanguage = (language: string) => (language === 'nl' ? 'nl-NL' : 'en-US');
const today = () => new Date().toISOString().slice(0, 10);

/** One title of a TMDB list (people and anything else: null). */
export function fromTmdbItem(x: Raw, mediaType?: 'movie' | 'tv'): Omit<SeerrResult, 'state'> | null {
  const type = x.media_type ?? mediaType;
  if (type !== 'movie' && type !== 'tv') return null;
  const id = Number(x.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    mediaType: type,
    tmdbId: id,
    title: String(x.title ?? x.name ?? ''),
    year: yearOf(x.release_date ?? x.first_air_date),
    ...(typeof x.vote_average === 'number' ? { rating: Math.round(x.vote_average * 10) / 10 } : {}),
    overview: String(x.overview ?? ''),
    posterPath: str(x.poster_path),
  };
}

/** The TMDB question behind a row of the catalog (the same rows Seerr showed). */
export function rowQuestion(row: DiscoverRow, page: number, language: string): { path: string; params: Record<string, string | number> } {
  const base = { page, language };
  const discover = { ...base, sort_by: 'popularity.desc', include_adult: 'false' };
  switch (row.kind) {
    case 'trending':
      return { path: '/trending/all/day', params: base };
    case 'movies':
      return { path: '/discover/movie', params: { ...discover, ...(row.genre ? { with_genres: row.genre } : {}) } };
    case 'tv':
      return { path: '/discover/tv', params: { ...discover, ...(row.genre ? { with_genres: row.genre } : {}) } };
    case 'upcomingMovies':
      return { path: '/discover/movie', params: { ...discover, 'primary_release_date.gte': today() } };
    case 'upcomingTv':
      return { path: '/discover/tv', params: { ...discover, 'first_air_date.gte': today() } };
  }
}

/**
 * The catalog (titles that are not in the library): trending, popular, coming soon, genres, search,
 * a title's page and titles like it. Straight from TMDB (with this server's own key, or through
 * vidalune.com) when it can; where requests stand comes from Seerr. Without TMDB, all of it comes
 * from Seerr as before.
 */
export interface RequestStates {
  knownStates(): Promise<Map<string, RequestState>>;
  record(mediaType: 'movie' | 'tv', tmdbId: number): Promise<SeerrRecord | null>;
}

export class DiscoverCatalog {
  private readonly pages = new Map<string, { until: number; page: Omit<SeerrPage, 'results'> & { results: Array<Omit<SeerrResult, 'state'>> } }>();
  private readonly details = new Map<string, { until: number; details: Omit<SeerrDetails, 'state' | 'seasons' | 'download'> & { seasons: Array<{ seasonNumber: number; episodeCount: number; name: string | null }> } }>();

  /** Where requests stand: Seerr's word and Vidalune's own requests (set once the request desk exists). */
  states: RequestStates | null = null;

  constructor(
    private readonly tmdb: TmdbClient,
    private readonly seerr: SeerrService,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * TMDB first; when it cannot be asked (vidalune.com not updated yet, or away) and Seerr is set up,
   * the catalog comes from Seerr as before.
   */
  private async either<T>(fromTmdb: () => Promise<T>, fromSeerr: () => Promise<T>): Promise<T> {
    if (!this.fromTmdb) return fromSeerr();
    try {
      return await fromTmdb();
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 502 && this.seerr.configured()) {
        log.debug('Catalog from Seerr: TMDB could not be asked.');
        return fromSeerr();
      }
      throw err;
    }
  }

  /** Whether the catalog comes from TMDB (else from Seerr). */
  get fromTmdb(): boolean {
    return this.tmdb.configured;
  }

  async search(query: string, page: number, language: string): Promise<SeerrPage> {
    return this.either(
      async () => this.withStates(await this.page('/search/multi', { query, page, language: tmdbLanguage(language), include_adult: 'false' }, page)),
      () => this.seerr.search(query, page, language),
    );
  }

  async discover(row: DiscoverRow, page: number, language: string): Promise<SeerrPage> {
    const q = rowQuestion(row, page, tmdbLanguage(language));
    const type = row.kind === 'movies' || row.kind === 'upcomingMovies' ? 'movie' : row.kind === 'tv' || row.kind === 'upcomingTv' ? 'tv' : undefined;
    return this.either(
      async () => this.withStates(await this.page(q.path, q.params, page, type)),
      () => this.seerr.discover(row, page, language),
    );
  }

  async recommendations(mediaType: 'movie' | 'tv', tmdbId: number, language: string): Promise<SeerrPage> {
    return this.either(
      async () => this.withStates(await this.page(`/${mediaType}/${tmdbId}/recommendations`, { page: 1, language: tmdbLanguage(language) }, 1, mediaType)),
      () => this.seerr.recommendations(mediaType, tmdbId, language),
    );
  }

  /** A title's page: what TMDB says of it, and where it (and each season) stands in Seerr. */
  async title(mediaType: 'movie' | 'tv', tmdbId: number, language: string): Promise<SeerrDetails> {
    return this.either(
      () => this.titleFromTmdb(mediaType, tmdbId, language),
      () => this.seerr.details(mediaType, tmdbId, language),
    );
  }

  private async titleFromTmdb(mediaType: 'movie' | 'tv', tmdbId: number, language: string): Promise<SeerrDetails> {
    const key = `${mediaType}:${tmdbId}:${language}`;
    let hit = this.details.get(key);
    if (!hit || hit.until <= this.now()) {
      const x = await this.ask<Raw>(`/${mediaType}/${tmdbId}`, { append_to_response: 'credits', language: tmdbLanguage(language) });
      const seasons = Array.isArray(x.seasons) ? (x.seasons as Raw[]) : [];
      const credits = ((x.credits as { cast?: Raw[] } | undefined)?.cast ?? []) as Raw[];
      const votes = typeof x.vote_count === 'number' ? x.vote_count : 0;
      hit = {
        until: this.now() + DETAILS_FRESH_MS,
        details: {
          mediaType,
          tmdbId,
          title: String(x.title ?? x.name ?? ''),
          year: yearOf(x.release_date ?? x.first_air_date),
          overview: String(x.overview ?? ''),
          posterPath: str(x.poster_path),
          genres: Array.isArray(x.genres) ? (x.genres as Raw[]).map((g) => String(g.name ?? '')).filter(Boolean) : [],
          runtime: mediaType === 'movie' && typeof x.runtime === 'number' ? x.runtime : null,
          seasons: seasons
            .filter((s) => Number(s.season_number ?? 0) > 0)
            .map((s) => ({ seasonNumber: Number(s.season_number), episodeCount: Number(s.episode_count ?? 0), name: str(s.name) })),
          backdropPath: str(x.backdrop_path),
          tagline: str(x.tagline),
          rating: typeof x.vote_average === 'number' && x.vote_average > 0 && votes >= 10 ? Math.round(x.vote_average * 10) / 10 : null,
          releaseDate: str(x.release_date) ?? str(x.first_air_date),
          cast: credits
            .slice(0, 20)
            .map((c) => ({ id: Number(c.id), name: String(c.name ?? ''), character: str(c.character), profilePath: str(c.profile_path) }))
            .filter((c) => c.name),
        },
      };
      this.keep(this.details, key, hit);
    }
    const record = await this.record(mediaType, tmdbId);
    const d = hit.details;
    return { ...d, state: record?.state ?? null, seasons: d.seasons.map((s) => ({ ...s, state: record?.season(s.seasonNumber) ?? null })), download: record?.download ?? null };
  }

  /** Something was requested or cancelled: where requests stand is asked again. */
  forget(): void {
    this.seerr.forget();
  }

  /** What Seerr knows of one title (null: Seerr is not set up or did not answer; the page still opens). */
  private async record(mediaType: 'movie' | 'tv', tmdbId: number): Promise<SeerrRecord | null> {
    try {
      if (this.states) return await this.states.record(mediaType, tmdbId);
      if (!this.seerr.configured()) return null;
      return await this.seerr.record(mediaType, tmdbId);
    } catch (err) {
      log.debug(`Seerr did not say where ${mediaType} ${tmdbId} stands: ${(err as Error).message}`);
      return null;
    }
  }

  /** A page of titles from TMDB, kept a while (the same for everyone). */
  private async page(path: string, params: Record<string, string | number>, page: number, mediaType?: 'movie' | 'tv') {
    const key = `${path}?${Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join('&')}`;
    const hit = this.pages.get(key);
    if (hit && hit.until > this.now()) return hit.page;
    const r = await this.ask<{ page?: number; total_pages?: number; results?: Raw[] }>(path, params);
    const results = (r.results ?? []).map((x) => fromTmdbItem(x, mediaType)).filter((x): x is NonNullable<typeof x> => x !== null);
    const result = { page: r.page ?? page, totalPages: Math.max(1, Math.min(r.total_pages ?? 1, MAX_PAGES)), results };
    this.keep(this.pages, key, { until: this.now() + PAGE_FRESH_MS, page: result });
    return result;
  }

  /** Where each title stands in Seerr (nothing when Seerr is not set up or does not answer). */
  private async withStates(page: Omit<SeerrPage, 'results'> & { results: Array<Omit<SeerrResult, 'state'>> }): Promise<SeerrPage> {
    let states = new Map<string, RequestState>();
    if (this.states || this.seerr.configured()) {
      try {
        states = this.states ? await this.states.knownStates() : await this.seerr.knownStates();
      } catch (err) {
        log.debug(`Seerr did not say where requests stand: ${(err as Error).message}`);
      }
    }
    return { ...page, results: page.results.map((x) => ({ ...x, state: states.get(`${x.mediaType}:${x.tmdbId}`) ?? null })) };
  }

  private async ask<T>(path: string, params: Record<string, string | number>): Promise<T> {
    try {
      return await this.tmdb.ask<T>(path, params);
    } catch (err) {
      if (err instanceof TmdbError && err.status === 404) throw new HttpError(404, 'This title is not known.');
      log.warn(`Catalog: ${(err as Error).message}`);
      throw new HttpError(502, 'The catalog could not be loaded. Try again later.');
    }
  }

  private keep<V>(map: Map<string, V>, key: string, value: V): void {
    map.delete(key);
    map.set(key, value);
    if (map.size > 500) map.delete(map.keys().next().value!);
  }
}
