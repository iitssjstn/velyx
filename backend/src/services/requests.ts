import { and, desc, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { episodes, mediaFiles, movies, seerrRequests, shows } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import type { ArrService, ArrServiceName } from './arr.js';
import type { Download, RequestState, SeerrRecord, SeerrService } from './seerr.js';
import type { SettingsService } from './settings.js';
import type { TmdbClient, TmdbTvDetails } from './tmdb.js';
import type { UserNotices } from './user-notices.js';

const log = createLogger('requests');

type Row = typeof seerrRequests.$inferSelect;

/** States in which Sonarr or Radarr may still be fetching a request. */
const FETCHING = new Set<string>(['approved', 'processing', 'partiallyAvailable']);
/** States of a request that Vidalune sent to Sonarr/Radarr. */
const SENT = new Set<string>(['approved', 'processing', 'partiallyAvailable', 'available']);
/** A stored state is asked again after this long (also when it did not change). */
export const STATE_FRESH_MS = 5 * 60_000;
/** A show whose TVDB id nobody knew is looked up again after this long. */
const TVDB_RETRY_MS = 60 * 60_000;
/** Requests of Seerr's asked about per round of looking (Seerr is not flooded). */
const SEERR_PER_SWEEP = 20;

export const serviceFor = (mediaType: 'movie' | 'tv'): ArrServiceName => (mediaType === 'movie' ? 'radarr' : 'sonarr');

export function seasonsOf(row: Pick<Row, 'seasons'>): number[] | null {
  if (!row.seasons) return null;
  try {
    const v = JSON.parse(row.seasons) as unknown;
    return Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : null;
  } catch {
    return null;
  }
}

/** A quality profile and/or folder of Radarr/Sonarr chosen for one request, instead of the usual ones. */
export interface RequestChoice {
  qualityProfileId?: number;
  rootFolder?: string;
}

/**
 * Requests without Seerr: Vidalune keeps them itself, an administrator approves them (or they are
 * approved straight away), and approved ones go to Radarr (movies) or Sonarr (shows) with the profile
 * and folder chosen under Admin → Integrations. Where they stand follows from the library here and
 * the download queue of Sonarr/Radarr. Seerr stays the stand-in: while Vidalune is not chosen (or not
 * set up for a kind of title), requests go to Seerr as before.
 */
export class RequestDesk {
  constructor(
    private readonly db: DB,
    private readonly settings: SettingsService,
    private readonly arr: ArrService,
    private readonly seerr: SeerrService,
    private readonly tmdb: TmdbClient,
    private readonly notices: UserNotices,
    private readonly lookupTvdb?: (title: string, year: number) => Promise<number | null>,
  ) {}

  private sweeping = false;
  /** Requests whose TVDB id could not be found, and when that was (their progress is asked every few seconds). */
  private readonly noTvdb = new Map<number, number>();
  private timer: NodeJS.Timeout | null = null;

  /** Looks every quarter of an hour whether what was asked for has come (besides after each scan). */
  start(everyMs = 15 * 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep(), everyMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Stores where a request stands now; the first time it is on the server, whoever asked for it is
   * told (once).
   */
  settle(row: Row, state: RequestState | 'removed'): void {
    const at = Date.now();
    const tell = state === 'available' && row.toldAt === null;
    if (state !== row.state || tell || at - row.updatedAt > STATE_FRESH_MS) {
      this.db.update(seerrRequests).set({ state, updatedAt: at, ...(tell ? { toldAt: at } : {}) }).where(eq(seerrRequests.id, row.id)).run();
      row.state = state;
      row.updatedAt = at;
    }
    if (tell) {
      row.toldAt = at;
      this.notices.add({ userId: row.userId, kind: 'requestAvailable', mediaType: row.mediaType, tmdbId: row.tmdbId, title: row.title, posterPath: row.posterPath, seasons: row.mediaType === 'tv' ? seasonsOf(row) : null });
    }
  }

  /** Tells whoever asked that an administrator declined their request (with why, when given). */
  declined(row: Row, reason: string | null): void {
    this.notices.add({ userId: row.userId, kind: 'requestDeclined', mediaType: row.mediaType, tmdbId: row.tmdbId, title: row.title, posterPath: row.posterPath, reason });
  }

  /**
   * Goes over the requests that are under way (also nobody looking at a list): what is on the server
   * now is marked so, and whoever asked is told. Seerr is asked about a few of its own per round.
   */
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const rows = this.db
        .select()
        .from(seerrRequests)
        .where(and(isNull(seerrRequests.toldAt), notInArray(seerrRequests.state, ['requested', 'declined', 'failed', 'removed'])))
        .orderBy(desc(seerrRequests.createdAt))
        .limit(500)
        .all();
      let askedSeerr = 0;
      for (const r of rows) {
        try {
          if (r.via === 'vidalune') this.settle(r, this.stateHere(r));
          else if (r.seerrId !== null && this.seerr.configured() && askedSeerr < SEERR_PER_SWEEP) {
            askedSeerr++;
            const status = await this.seerr.requestStatus(r.seerrId);
            this.settle(r, status?.state ?? 'removed');
          }
        } catch (err) {
          log.debug(`Could not check request "${r.title}": ${(err as Error).message}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }

  /** Whether Vidalune can send this kind of title to Sonarr/Radarr: connected, with a profile and folder. */
  ready(service: ArrServiceName): boolean {
    const target = this.settings.get().requests[service];
    return this.arr.configured(service) && Boolean(target?.qualityProfileId) && Boolean(target?.rootFolder);
  }

  /** Who takes new requests of this kind: Vidalune (chosen and set up), else Seerr (set up), else nobody. */
  handler(mediaType: 'movie' | 'tv'): 'vidalune' | 'seerr' | null {
    if (this.settings.get().requests.via === 'vidalune' && this.ready(serviceFor(mediaType))) return 'vidalune';
    if (this.seerr.configured()) return 'seerr';
    return null;
  }

  /** Whether requests can be made at all (by either). */
  configured(): boolean {
    return this.handler('movie') !== null || this.handler('tv') !== null;
  }

  /** Vidalune handles requests itself for at least one kind of title. */
  vidaluneActive(): boolean {
    return this.handler('movie') === 'vidalune' || this.handler('tv') === 'vidalune';
  }

  /**
   * After a request is cancelled (and removed): Radarr/Sonarr stop fetching what only that request
   * asked for (see `ArrService.withdraw`). What another open request still asks for is left alone,
   * and so is a title that is already here in full. Null when there was nothing to stop.
   */
  async stopFetching(row: Row): Promise<{ downloads: number; removed: boolean } | null> {
    const service = serviceFor(row.mediaType as 'movie' | 'tv');
    if (!this.arr.configured(service) || row.state === 'available' || row.state === 'declined') return null;
    const others = this.db
      .select()
      .from(seerrRequests)
      .where(and(eq(seerrRequests.mediaType, row.mediaType), eq(seerrRequests.tmdbId, row.tmdbId), notInArray(seerrRequests.state, ['declined', 'removed', 'failed'])))
      .all()
      .filter((r) => r.id !== row.id);
    let seasons: number[] | null = null;
    if (row.mediaType === 'movie') {
      if (others.length) return null;
    } else {
      const asked = seasonsOf(row);
      const kept = others.map(seasonsOf);
      // Another request for the whole show (or one that never said its seasons) keeps it all.
      if (kept.some((k) => k === null)) return null;
      const keptSeasons = new Set(kept.flat() as number[]);
      if (asked === null) {
        if (keptSeasons.size) return null;
      } else {
        seasons = asked.filter((n) => !keptSeasons.has(n));
        if (!seasons.length) return null;
      }
    }
    return this.arr.withdraw(service, { tmdbId: row.tmdbId, tvdbId: row.tvdbId }, seasons);
  }

  /** Throws unless Radarr/Sonarr really have the quality profile and folder an administrator chose for this request. */
  async checkChoice(row: Row, choice: RequestChoice): Promise<void> {
    const service = serviceFor(row.mediaType);
    const name = service === 'sonarr' ? 'Sonarr' : 'Radarr';
    if (!this.arr.configured(service)) throw new HttpError(409, `${name} is not connected.`);
    const [profiles, folders] = await Promise.all([this.arr.qualityProfiles(service), this.arr.rootFolders(service)]);
    if (choice.qualityProfileId && !profiles.some((p) => p.id === choice.qualityProfileId)) throw new HttpError(400, `${name} has no such quality profile.`);
    if (choice.rootFolder && !folders.some((f) => f.path === choice.rootFolder)) throw new HttpError(400, `${name} has no such folder.`);
  }

  /**
   * Sends a request of Vidalune's to Radarr or Sonarr, with the usual quality profile and folder or
   * the ones chosen for it (`choice`). On success it is approved; when that fails the request is
   * marked failed with the reason (an administrator can try again) and the error is thrown.
   */
  async send(row: Row, choice?: RequestChoice): Promise<Row> {
    const service = serviceFor(row.mediaType);
    const now = Date.now();
    let tvdbId: number | null = null;
    try {
      const saved = this.settings.get().requests[service];
      const to = { qualityProfileId: choice?.qualityProfileId ?? saved?.qualityProfileId ?? null, rootFolder: choice?.rootFolder ?? saved?.rootFolder ?? '' };
      if (!this.arr.configured(service) || !to.qualityProfileId || !to.rootFolder) {
        throw new HttpError(409, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} is not set up for requests. Choose a quality profile and folder under Admin → Integrations.`);
      }
      if (row.mediaType === 'movie') {
        const m = await this.tmdb.movie(row.tmdbId);
        await this.arr.addMovie({ tmdbId: row.tmdbId, title: m.title ?? row.title, year: yearOf(m.release_date) }, { qualityProfileId: to.qualityProfileId, rootFolder: to.rootFolder });
      } else {
        const s = await this.tmdb.show(row.tmdbId);
        tvdbId = await this.findTvdbId(row, s);
        if (!tvdbId) throw new HttpError(409, 'Sonarr cannot add this show: TMDB does not know its TVDB id.');
        const all = (s.seasons ?? []).map((x) => x.season_number).filter((n): n is number => Number.isInteger(n) && n > 0);
        const wanted = seasonsOf(row) ?? all;
        await this.arr.addSeries({ tvdbId, title: s.name ?? row.title, year: yearOf(s.first_air_date), seasons: all, anime: isAnime(s) }, wanted, { qualityProfileId: to.qualityProfileId, rootFolder: to.rootFolder });
      }
    } catch (err) {
      const reason = err instanceof HttpError ? err.message : (err as Error).message;
      this.db.update(seerrRequests).set({ state: 'failed', error: reason.slice(0, 500), updatedAt: now }).where(eq(seerrRequests.id, row.id)).run();
      log.warn(`Request "${row.title}" could not be sent to ${service}: ${reason}`);
      throw err instanceof HttpError ? err : new HttpError(502, reason);
    }
    this.db.update(seerrRequests).set({ state: 'approved', error: null, tvdbId, updatedAt: now }).where(eq(seerrRequests.id, row.id)).run();
    return { ...row, state: 'approved', error: null, tvdbId, updatedAt: now };
  }

  /** The TVDB id of a show (Sonarr goes by it): from TMDB, else TheTVDB, else Sonarr's own search. */
  private async findTvdbId(row: Row, show: TmdbTvDetails): Promise<number | null> {
    if (show.external_ids?.tvdb_id) return show.external_ids.tvdb_id;
    const title = show.original_name || show.name || row.title;
    const year = yearOf(show.first_air_date);
    const found = year && this.lookupTvdb ? await this.lookupTvdb(title, year).catch(() => null) : null;
    return found ?? (await this.arr.lookupSeriesId(title, year, row.tmdbId));
  }

  /**
   * The TVDB id a request was sent to Sonarr with. One from before it was kept (or taken over from
   * Seerr) is looked up the same way as when sending, once, and kept.
   */
  private async tvdbIdOf(row: Row): Promise<number | null> {
    if (row.tvdbId) return row.tvdbId;
    if (Date.now() - (this.noTvdb.get(row.id) ?? 0) < TVDB_RETRY_MS) return null;
    const tvdbId = await this.findTvdbId(row, await this.tmdb.show(row.tmdbId));
    if (tvdbId) {
      this.db.update(seerrRequests).set({ tvdbId }).where(eq(seerrRequests.id, row.id)).run();
      this.noTvdb.delete(row.id);
    } else this.noTvdb.set(row.id, Date.now());
    return tvdbId;
  }

  /**
   * Where a request of Vidalune's stands now: once sent, it is processing until it is on this server
   * (some seasons: partly), and how far Sonarr/Radarr are with fetching it.
   */
  async follow(row: Row): Promise<{ state: RequestState; download: Download | null }> {
    const state = row.state as RequestState;
    if (!SENT.has(state)) return { state, download: null };
    const next = this.stateHere(row);
    const download = next === 'available' ? null : await this.downloadOf(row.mediaType, row.tmdbId, row);
    return { state: next, download };
  }

  /**
   * How far Sonarr/Radarr are with fetching a title (null: nothing in their queue, or they do not
   * answer). With the request it belongs to, a show Sonarr has no TMDB id of is found by its TVDB id.
   */
  async downloadOf(mediaType: 'movie' | 'tv', tmdbId: number, row?: Row): Promise<Download | null> {
    const service = serviceFor(mediaType);
    if (!this.arr.configured(service)) return null;
    try {
      let item = (await this.arr.cachedList(service)).find((i) => i.tmdbId === tmdbId);
      if (!item && mediaType === 'tv' && row) {
        const tvdbId = await this.tvdbIdOf(row);
        if (tvdbId) item = (await this.arr.cachedList(service)).find((i) => i.tvdbId === tvdbId);
      }
      return item ? await this.arr.progress(service, item.id) : null;
    } catch (err) {
      log.debug(`No progress from ${service}: ${(err as Error).message}`);
      return null;
    }
  }

  /** Where titles stand, for the catalog rows: Seerr's word, or Vidalune's own requests. */
  async knownStates(): Promise<Map<string, RequestState>> {
    const states = this.seerr.configured() ? await this.seerr.knownStates().catch(() => new Map<string, RequestState>()) : new Map<string, RequestState>();
    // Vidalune's own requests (newest first) win over what Seerr knows.
    const own = new Map<string, RequestState>();
    for (const r of this.db.select().from(seerrRequests).where(eq(seerrRequests.via, 'vidalune')).orderBy(desc(seerrRequests.createdAt)).limit(2000).all()) {
      const key = `${r.mediaType}:${r.tmdbId}`;
      if (!own.has(key) && r.state !== 'removed') own.set(key, r.state as RequestState);
    }
    for (const [k, v] of own) states.set(k, v);
    return states;
  }

  /** Where one title stands (per season for a show) and how far fetching it is. */
  async record(mediaType: 'movie' | 'tv', tmdbId: number): Promise<SeerrRecord | null> {
    const rows = this.db
      .select()
      .from(seerrRequests)
      .where(and(eq(seerrRequests.via, 'vidalune'), eq(seerrRequests.mediaType, mediaType), eq(seerrRequests.tmdbId, tmdbId)))
      .orderBy(desc(seerrRequests.createdAt))
      .all()
      .filter((r) => r.state !== 'removed');
    if (rows.length === 0) {
      const seerr = this.seerr.configured() ? await this.seerr.record(mediaType, tmdbId) : null;
      // Sonarr/Radarr fetching it without a request here (a new season of a show they follow).
      if (this.vidaluneActive() && !seerr?.download) {
        const download = await this.downloadOf(mediaType, tmdbId);
        if (download) return { state: seerr?.state ?? null, season: seerr?.season ?? (() => null), download };
      }
      return seerr;
    }
    const followed = await Promise.all(rows.map(async (r) => ({ r, ...(await this.follow(r)) })));
    // Only a request that names a season says where that season stands (one from before that never
    // said its seasons does not hold up the others).
    const season = (n: number) => followed.find((x) => (seasonsOf(x.r) ?? []).includes(n))?.state ?? null;
    const fetching = followed.some((x) => FETCHING.has(x.state));
    return { state: followed[0]!.state, season, download: fetching ? (followed.find((x) => x.download)?.download ?? null) : null };
  }

  /**
   * Takes over the requests made from Vidalune through Seerr: from now on Vidalune follows them (and
   * approves the ones still waiting). Seerr itself is left as it is, so switching back stays possible.
   * Returns how many were taken over.
   */
  async importFromSeerr(): Promise<number> {
    const rows = this.db.select().from(seerrRequests).where(and(eq(seerrRequests.via, 'seerr'), isNotNull(seerrRequests.seerrId))).all();
    let taken = 0;
    for (const r of rows) {
      if (r.state === 'removed') continue;
      // The seasons asked for here, unless Seerr says otherwise (it may have cleaned the request up).
      let seasons: number[] | null = seasonsOf(r);
      let state = r.state;
      if (this.seerr.configured()) {
        try {
          const s = await this.seerr.requestStatus(r.seerrId!);
          if (s) {
            if (s.seasons.length) seasons = s.seasons;
            if (s.state) state = s.state;
          }
        } catch {
          /* Seerr away: the last known state */
        }
      }
      this.db
        .update(seerrRequests)
        .set({ via: 'vidalune', state, seasons: r.mediaType === 'tv' && seasons ? JSON.stringify(seasons) : null, updatedAt: Date.now() })
        .where(eq(seerrRequests.id, r.id))
        .run();
      taken++;
    }
    return taken;
  }

  /** Where a request Vidalune sent stands, from what is on this server. */
  private stateHere(row: Row): RequestState {
    if (!SENT.has(row.state)) return row.state as RequestState;
    const here = this.here(row.mediaType, row.tmdbId);
    if (row.mediaType === 'movie') return here.size > 0 ? 'available' : 'processing';
    const wanted = seasonsOf(row);
    const got = wanted ? wanted.filter((n) => here.has(n)).length : here.size;
    if (wanted) return got === wanted.length && got > 0 ? 'available' : got > 0 ? 'partiallyAvailable' : 'processing';
    return got > 0 ? 'partiallyAvailable' : 'processing';
  }

  /** Movies (a set with one 0) or seasons of a show (by TMDB id) that have a file on this server. */
  private here(mediaType: 'movie' | 'tv', tmdbId: number): Set<number> {
    if (mediaType === 'movie') {
      const ids = this.db.select({ id: movies.id }).from(movies).where(eq(movies.tmdbId, tmdbId)).all().map((m) => m.id);
      if (!ids.length) return new Set();
      const file = this.db.select({ id: mediaFiles.id }).from(mediaFiles).where(inArray(mediaFiles.movieId, ids)).limit(1).get();
      return file ? new Set([0]) : new Set();
    }
    const rows = this.db
      .selectDistinct({ season: episodes.seasonNumber })
      .from(episodes)
      .innerJoin(shows, eq(shows.id, episodes.showId))
      .innerJoin(mediaFiles, eq(mediaFiles.episodeId, episodes.id))
      .where(eq(shows.tmdbId, tmdbId))
      .all();
    return new Set(rows.map((r) => r.season));
  }
}

function yearOf(date: unknown): number | null {
  return typeof date === 'string' && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null;
}

/** TMDB's genre "Animation". */
const ANIMATION = 16;

/** Japanese animation, as TMDB describes a show: Sonarr follows it as anime. */
export function isAnime(s: Pick<TmdbTvDetails, 'genres' | 'original_language' | 'origin_country'>): boolean {
  const animated = (s.genres ?? []).some((g) => g.id === ANIMATION);
  return animated && (s.original_language === 'ja' || (s.origin_country ?? []).includes('JP'));
}
