import { createHash } from 'node:crypto';
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { episodes, mediaFiles, movies, shows, watchProgress } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import type { FetchLike } from './tmdb.js';
import { COMPLETION_THRESHOLD } from '../routes/user-data.js';

/**
 * Watch history from another media server, so people who move to Vidalune keep what they watched:
 * Plex (with the server owner's token) or Jellyfin (with an API key). Titles are matched on their
 * TMDB / IMDb / TVDB ids (and episodes on season and episode number), never on file names, so
 * different folder names do not matter. Nothing that is already in Vidalune is undone.
 */
export type ImportSource = 'plex' | 'jellyfin';

export interface SourceUser {
  id: string;
  name: string;
  /** Watched and resume points (true), or only what was watched (Plex users other than the owner). */
  full: boolean;
}

export interface SourceIds {
  tmdb?: number;
  imdb?: string;
  tvdb?: number;
}

/** One movie or episode the person watched or started, as the other server reports it. */
export interface SourceItem {
  kind: 'movie' | 'episode';
  /** A movie's own ids, or the series' ids for an episode. */
  ids: SourceIds;
  season?: number;
  episode?: number;
  watched: boolean;
  positionSec: number;
  durationSec: number;
  playCount: number;
  /** ms since epoch, when last watched; null = unknown. */
  lastViewedAt: number | null;
  /** For the list of titles not found here ("Show · S01E02", "Movie (1999)"). */
  label: string;
}

export interface ImportCounts {
  movies: number;
  episodes: number;
  inProgress: number;
  /** Already the same or newer in Vidalune: left alone. */
  unchanged: number;
  /** Not in this server's libraries. */
  missing: number;
  /** A few of the titles that were not found. */
  missingTitles: string[];
}

const TIMEOUT_MS = 30_000;
const PAGE = 500;
/** What one import may read from the other server at most (pages × page size). */
const MAX_PAGES = 400;
/** What was read is kept a few minutes, so "Import" after the preview does not read everything again. */
const CACHE_MS = 10 * 60_000;

const TICKS_PER_SEC = 10_000_000;

export function plexGuidIds(guids: Array<string | undefined | null>): SourceIds {
  const ids: SourceIds = {};
  for (const raw of guids) {
    if (!raw) continue;
    const g = raw.toLowerCase();
    const value = raw.replace(/^[^:]+:\/\//, '').replace(/\?.*$/, '');
    if (/^(tmdb|com\.plexapp\.agents\.themoviedb):\/\//.test(g)) {
      const n = Number(value);
      if (Number.isInteger(n) && n > 0) ids.tmdb ??= n;
    } else if (/^(tvdb|com\.plexapp\.agents\.thetvdb):\/\//.test(g)) {
      const n = Number(value.split('/')[0]);
      if (Number.isInteger(n) && n > 0) ids.tvdb ??= n;
    } else if (/^(imdb|com\.plexapp\.agents\.imdb):\/\//.test(g)) {
      if (/^tt\d{3,12}$/.test(value)) ids.imdb ??= value;
    }
  }
  return ids;
}

export function jellyfinIds(provider: Record<string, string | null | undefined> | null | undefined): SourceIds {
  const ids: SourceIds = {};
  if (!provider) return ids;
  const get = (name: string) => {
    const key = Object.keys(provider).find((k) => k.toLowerCase() === name);
    return key ? provider[key] ?? undefined : undefined;
  };
  const tmdb = Number(get('tmdb'));
  if (Number.isInteger(tmdb) && tmdb > 0) ids.tmdb = tmdb;
  const tvdb = Number(get('tvdb'));
  if (Number.isInteger(tvdb) && tvdb > 0) ids.tvdb = tvdb;
  const imdb = get('imdb');
  if (imdb && /^tt\d{3,12}$/.test(imdb)) ids.imdb = imdb;
  return ids;
}

const hasIds = (ids: SourceIds) => Boolean(ids.tmdb || ids.imdb || ids.tvdb);

// --- Plex answers (JSON with Accept: application/json) ---
const plexGuid = z.object({ id: z.string().max(300) }).passthrough();
const plexItem = z
  .object({
    ratingKey: z.union([z.string(), z.number()]).transform(String),
    type: z.string().max(40).optional(),
    title: z.string().max(500).optional(),
    year: z.number().optional(),
    guid: z.string().max(500).optional(),
    Guid: z.array(plexGuid).max(50).optional(),
    viewCount: z.number().optional(),
    viewOffset: z.number().optional(),
    lastViewedAt: z.number().optional(),
    viewedAt: z.number().optional(),
    duration: z.number().optional(),
    grandparentRatingKey: z.union([z.string(), z.number()]).transform(String).optional(),
    grandparentKey: z.string().max(200).optional(),
    grandparentTitle: z.string().max(500).optional(),
    parentIndex: z.number().optional(),
    index: z.number().optional(),
  })
  .passthrough();
type PlexItem = z.infer<typeof plexItem>;
const paging = { totalSize: z.number().optional(), size: z.number().optional() };
const plexAccounts = z.object({ MediaContainer: z.object({ Account: z.array(z.object({ id: z.number(), name: z.string().max(200).optional() }).passthrough()).optional(), ...paging }).passthrough() }).passthrough();
const plexSections = z
  .object({ MediaContainer: z.object({ Directory: z.array(z.object({ key: z.union([z.string(), z.number()]).transform(String), type: z.string().max(40) }).passthrough()).optional(), ...paging }).passthrough() })
  .passthrough();
const plexMetadata = z.object({ MediaContainer: z.object({ Metadata: z.array(plexItem).optional(), ...paging }).passthrough() }).passthrough();

// --- Jellyfin answers ---
const jellyfinUsers = z.array(z.object({ Id: z.string().max(100), Name: z.string().max(200) }).passthrough()).max(1000);
const jellyfinItem = z
  .object({
    Id: z.string().max(100),
    Name: z.string().max(500).optional(),
    Type: z.string().max(40).optional(),
    ProductionYear: z.number().nullish(),
    ProviderIds: z.record(z.string(), z.string().nullish()).nullish(),
    RunTimeTicks: z.number().nullish(),
    SeriesId: z.string().max(100).nullish(),
    SeriesName: z.string().max(500).nullish(),
    ParentIndexNumber: z.number().nullish(),
    IndexNumber: z.number().nullish(),
    UserData: z
      .object({
        Played: z.boolean().nullish(),
        PlaybackPositionTicks: z.number().nullish(),
        PlayCount: z.number().nullish(),
        LastPlayedDate: z.string().max(60).nullish(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();
type JellyfinItem = z.infer<typeof jellyfinItem>;
const jellyfinItems = z.object({ Items: z.array(jellyfinItem), TotalRecordCount: z.number().optional() }).passthrough();

const episodeLabel = (show: string | null | undefined, season?: number, episode?: number) =>
  `${show ?? '?'} · S${String(season ?? 0).padStart(2, '0')}E${String(episode ?? 0).padStart(2, '0')}`;
const movieLabel = (title: string | null | undefined, year: number | null | undefined) => (year ? `${title ?? '?'} (${year})` : title ?? '?');

export class HistoryImport {
  private cache = new Map<string, { at: number; items: Promise<SourceItem[]> }>();

  constructor(private readonly deps: { db: DB; fetchImpl?: FetchLike; now?: () => number }) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** The people on the other server. Also checks the address and the token. */
  async users(source: ImportSource, url: string, token: string): Promise<SourceUser[]> {
    if (source === 'plex') {
      const parsed = plexAccounts.safeParse(await this.plex(url, token, 'accounts'));
      if (!parsed.success) throw new HttpError(502, 'Plex returned an unexpected list of users.');
      return (parsed.data.MediaContainer.Account ?? [])
        .filter((a) => a.id > 0 && a.name?.trim())
        .map((a) => ({ id: String(a.id), name: a.name!.trim(), full: a.id === 1 }));
    }
    const parsed = jellyfinUsers.safeParse(await this.jellyfin(url, token, 'Users'));
    if (!parsed.success) throw new HttpError(502, 'Jellyfin returned an unexpected list of users.');
    return parsed.data.map((u) => ({ id: u.Id, name: u.Name, full: true }));
  }

  /** What one person watched or started on the other server (kept a few minutes). */
  items(source: ImportSource, url: string, token: string, user: string): Promise<SourceItem[]> {
    const key = createHash('sha256').update(JSON.stringify([source, url, token, user])).digest('hex');
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.at > CACHE_MS) this.cache.delete(k);
    const hit = this.cache.get(key);
    if (hit) return hit.items;
    const items = source === 'plex' ? this.plexItems(url, token, user) : this.jellyfinItems(url, token, user);
    this.cache.set(key, { at: now, items });
    items.catch(() => this.cache.delete(key));
    return items;
  }

  // ---------------------------------------------------------------- Plex

  private async plexPaged(url: string, token: string, resource: string): Promise<PlexItem[]> {
    const out: PlexItem[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const sep = resource.includes('?') ? '&' : '?';
      const raw = await this.plex(url, token, `${resource}${sep}X-Plex-Container-Start=${page * PAGE}&X-Plex-Container-Size=${PAGE}`);
      const parsed = plexMetadata.safeParse(raw);
      if (!parsed.success) throw new HttpError(502, 'Plex returned an unexpected list.');
      const batch = parsed.data.MediaContainer.Metadata ?? [];
      out.push(...batch);
      const total = parsed.data.MediaContainer.totalSize;
      if (batch.length < PAGE || (total !== undefined && out.length >= total)) break;
    }
    return out;
  }

  private async plexItems(url: string, token: string, user: string): Promise<SourceItem[]> {
    const sections = plexSections.safeParse(await this.plex(url, token, 'library/sections'));
    if (!sections.success) throw new HttpError(502, 'Plex returned an unexpected list of libraries.');
    const movieByKey = new Map<string, PlexItem>();
    const showIds = new Map<string, { ids: SourceIds; title: string | undefined }>();
    const episodeByKey = new Map<string, PlexItem>();
    for (const dir of sections.data.MediaContainer.Directory ?? []) {
      if (dir.type === 'movie') {
        for (const m of await this.plexPaged(url, token, `library/sections/${encodeURIComponent(dir.key)}/all?type=1&includeGuids=1`)) movieByKey.set(m.ratingKey, m);
      } else if (dir.type === 'show') {
        for (const s of await this.plexPaged(url, token, `library/sections/${encodeURIComponent(dir.key)}/all?type=2&includeGuids=1`)) {
          showIds.set(s.ratingKey, { ids: plexGuidIds([s.guid, ...(s.Guid ?? []).map((g) => g.id)]), title: s.title });
        }
        for (const e of await this.plexPaged(url, token, `library/sections/${encodeURIComponent(dir.key)}/all?type=4`)) episodeByKey.set(e.ratingKey, e);
      }
    }
    const movieItem = (m: PlexItem, state: Pick<SourceItem, 'watched' | 'positionSec' | 'playCount' | 'lastViewedAt'>): SourceItem => ({
      kind: 'movie',
      ids: plexGuidIds([m.guid, ...(m.Guid ?? []).map((g) => g.id)]),
      durationSec: (m.duration ?? 0) / 1000,
      label: movieLabel(m.title, m.year),
      ...state,
    });
    const episodeItem = (e: PlexItem, state: Pick<SourceItem, 'watched' | 'positionSec' | 'playCount' | 'lastViewedAt'>): SourceItem => {
      const showKey = e.grandparentRatingKey ?? e.grandparentKey?.split('/').pop() ?? '';
      const show = showIds.get(showKey);
      return {
        kind: 'episode',
        ids: show?.ids ?? {},
        season: e.parentIndex,
        episode: e.index,
        durationSec: (e.duration ?? 0) / 1000,
        label: episodeLabel(show?.title ?? e.grandparentTitle, e.parentIndex, e.index),
        ...state,
      };
    };

    // The owner (account 1): the library answers with the token's own watched state and resume points.
    if (user === '1') {
      const out: SourceItem[] = [];
      const state = (i: PlexItem) => ({
        watched: (i.viewCount ?? 0) > 0,
        positionSec: (i.viewOffset ?? 0) / 1000,
        playCount: i.viewCount ?? 0,
        lastViewedAt: i.lastViewedAt ? i.lastViewedAt * 1000 : null,
      });
      for (const m of movieByKey.values()) if ((m.viewCount ?? 0) > 0 || (m.viewOffset ?? 0) > 0) out.push(movieItem(m, state(m)));
      for (const e of episodeByKey.values()) if ((e.viewCount ?? 0) > 0 || (e.viewOffset ?? 0) > 0) out.push(episodeItem(e, state(e)));
      return out;
    }

    // Anyone else: the owner's token can read the server's history (what was watched to the end), not where they were.
    const history = await this.plexPaged(url, token, `status/sessions/history/all?accountID=${encodeURIComponent(user)}&sort=viewedAt:desc`);
    const seen = new Map<string, SourceItem>();
    for (const h of history) {
      const at = h.viewedAt ? h.viewedAt * 1000 : null;
      const prior = seen.get(h.ratingKey);
      if (prior) {
        prior.playCount += 1;
        continue;
      }
      const base = { watched: true, positionSec: 0, playCount: 1, lastViewedAt: at };
      let item: SourceItem | null = null;
      if (h.type === 'movie') {
        const m = movieByKey.get(h.ratingKey);
        item = m ? movieItem(m, base) : { kind: 'movie', ids: {}, durationSec: 0, label: movieLabel(h.title, h.year), ...base };
      } else if (h.type === 'episode') {
        item = episodeItem(episodeByKey.get(h.ratingKey) ?? h, base);
      }
      if (item) seen.set(h.ratingKey, item);
    }
    return [...seen.values()];
  }

  private async plex(baseUrl: string, token: string, resource: string): Promise<unknown> {
    return this.call('Plex', baseUrl, resource, {
      'X-Plex-Token': token,
      'X-Plex-Product': 'Vidalune',
      'X-Plex-Client-Identifier': 'vidalune-history-import',
    });
  }

  // ---------------------------------------------------------------- Jellyfin

  private async jellyfinPaged(url: string, token: string, user: string, query: string): Promise<JellyfinItem[]> {
    const out: JellyfinItem[] = [];
    let legacy = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const paging = `${query}&Recursive=true&EnableUserData=true&StartIndex=${page * PAGE}&Limit=${PAGE}`;
      let raw: unknown;
      if (!legacy) {
        try {
          raw = await this.jellyfin(url, token, `Items?userId=${encodeURIComponent(user)}&${paging}`);
        } catch (error) {
          // Jellyfin before 10.9 only knows /Users/{id}/Items.
          if (page > 0 || !(error instanceof HttpError) || !/find the Jellyfin API/.test(error.message)) throw error;
          legacy = true;
        }
      }
      if (legacy) raw = await this.jellyfin(url, token, `Users/${encodeURIComponent(user)}/Items?${paging}`);
      const parsed = jellyfinItems.safeParse(raw);
      if (!parsed.success) throw new HttpError(502, 'Jellyfin returned an unexpected list.');
      out.push(...parsed.data.Items);
      const total = parsed.data.TotalRecordCount;
      if (parsed.data.Items.length < PAGE || (total !== undefined && out.length >= total)) break;
    }
    return out;
  }

  private async jellyfinItems(url: string, token: string, user: string): Promise<SourceItem[]> {
    const touched = async (type: 'Movie' | 'Episode') => {
      const fields = `IncludeItemTypes=${type}&Fields=ProviderIds`;
      const byId = new Map<string, JellyfinItem>();
      for (const filter of ['IsPlayed', 'IsResumable']) for (const i of await this.jellyfinPaged(url, token, user, `${fields}&Filters=${filter}`)) byId.set(i.Id, i);
      return [...byId.values()];
    };
    const state = (i: JellyfinItem) => {
      const played = Boolean(i.UserData?.Played);
      const last = i.UserData?.LastPlayedDate ? Date.parse(i.UserData.LastPlayedDate) : NaN;
      return {
        watched: played,
        positionSec: (i.UserData?.PlaybackPositionTicks ?? 0) / TICKS_PER_SEC,
        durationSec: (i.RunTimeTicks ?? 0) / TICKS_PER_SEC,
        playCount: i.UserData?.PlayCount ?? (played ? 1 : 0),
        lastViewedAt: Number.isFinite(last) ? last : null,
      };
    };
    const out: SourceItem[] = [];
    for (const m of await touched('Movie')) out.push({ kind: 'movie', ids: jellyfinIds(m.ProviderIds), label: movieLabel(m.Name, m.ProductionYear), ...state(m) });
    const eps = await touched('Episode');
    if (eps.length) {
      const series = new Map<string, SourceIds>();
      for (const s of await this.jellyfinPaged(url, token, user, 'IncludeItemTypes=Series&Fields=ProviderIds')) series.set(s.Id, jellyfinIds(s.ProviderIds));
      for (const e of eps) {
        out.push({
          kind: 'episode',
          ids: (e.SeriesId && series.get(e.SeriesId)) || {},
          season: e.ParentIndexNumber ?? undefined,
          episode: e.IndexNumber ?? undefined,
          label: episodeLabel(e.SeriesName, e.ParentIndexNumber ?? undefined, e.IndexNumber ?? undefined),
          ...state(e),
        });
      }
    }
    return out;
  }

  private async jellyfin(baseUrl: string, token: string, resource: string): Promise<unknown> {
    // The Authorization header works on every Jellyfin 10.x (X-Emby-Token is off by default on newer ones).
    const safe = token.replace(/["\\\r\n]/g, '');
    return this.call('Jellyfin', baseUrl, resource, {
      Authorization: `MediaBrowser Client="Vidalune", Device="Vidalune", DeviceId="vidalune-history-import", Version="1", Token="${safe}"`,
    });
  }

  // ---------------------------------------------------------------- HTTP

  private async call(name: string, baseUrl: string, resource: string, headers: Record<string, string>): Promise<unknown> {
    const url = new URL(baseUrl);
    const [pathname, query] = resource.split('?');
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/${pathname}`;
    if (query) url.search = query;
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), { headers: { ...headers, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? '{name} did not answer in time. Try again later.' : 'Could not reach {name}. Check its address.', { name });
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(502, name === 'Plex' ? 'Plex refused the token. Check it and try again.' : 'Jellyfin refused the API key. Check it and try again.');
    if (response.status === 404) throw new HttpError(502, 'Could not find the {name} API. Check its address.', { name });
    if (!response.ok) throw new HttpError(502, '{name} returned an error ({status}).', { name, status: response.status });
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, '{name} returned an invalid response. Check its address.', { name });
    }
  }

  // ---------------------------------------------------------------- Vidalune side

  /**
   * Matches what was read with the titles here and, unless `dryRun`, writes it to `userId`'s watch
   * history. Something watched here stays watched; a resume point only moves if the other server's is
   * newer; a title can be watched in several libraries (both get it).
   */
  apply(userId: number, items: SourceItem[], dryRun: boolean): ImportCounts {
    const db = this.deps.db;
    const counts: ImportCounts = { movies: 0, episodes: 0, inProgress: 0, unchanged: 0, missing: 0, missingTitles: [] };
    const missing = (item: SourceItem) => {
      counts.missing += 1;
      if (counts.missingTitles.length < 20) counts.missingTitles.push(item.label);
    };

    const movieTargets = (ids: SourceIds): number[] => {
      if (!ids.tmdb && !ids.imdb) return [];
      const conds = [ids.tmdb ? eq(movies.tmdbId, ids.tmdb) : undefined, ids.imdb ? eq(movies.imdbId, ids.imdb) : undefined].filter(Boolean);
      return db.select({ id: movies.id }).from(movies).where(or(...conds)).all().map((r) => r.id);
    };
    const showCache = new Map<string, number[]>();
    const showTargets = (ids: SourceIds): number[] => {
      const key = JSON.stringify(ids);
      let hit = showCache.get(key);
      if (!hit) {
        const conds = [ids.tmdb ? eq(shows.tmdbId, ids.tmdb) : undefined, ids.tvdb ? eq(shows.tvdbId, ids.tvdb) : undefined, ids.imdb ? eq(shows.imdbId, ids.imdb) : undefined].filter(Boolean);
        hit = conds.length ? db.select({ id: shows.id }).from(shows).where(or(...conds)).all().map((r) => r.id) : [];
        showCache.set(key, hit);
      }
      return hit;
    };
    const episodeTargets = (item: SourceItem): number[] => {
      if (item.season === undefined || item.episode === undefined) return [];
      const showIds = showTargets(item.ids);
      if (!showIds.length) return [];
      return db
        .select({ id: episodes.id })
        .from(episodes)
        .where(and(inArray(episodes.showId, showIds), eq(episodes.seasonNumber, item.season), eq(episodes.episodeNumber, item.episode)))
        .all()
        .map((r) => r.id);
    };
    const localDuration = (target: { movieId?: number; episodeId?: number }): number | null => {
      const row = db
        .select({ d: mediaFiles.durationSec })
        .from(mediaFiles)
        .where(and(target.movieId ? eq(mediaFiles.movieId, target.movieId) : eq(mediaFiles.episodeId, target.episodeId!), isNotNull(mediaFiles.durationSec)))
        .get();
      return row?.d ?? null;
    };

    // The same title can come twice (a movie in two Plex libraries): the most watched / latest one wins.
    const merged = new Map<string, { item: SourceItem; targets: Array<{ movieId?: number; episodeId?: number }> }>();
    for (const item of items) {
      if (!item.watched && item.positionSec < 1) continue;
      const targets: Array<{ movieId?: number; episodeId?: number }> = !hasIds(item.ids)
        ? []
        : item.kind === 'movie'
          ? movieTargets(item.ids).map((movieId) => ({ movieId }))
          : episodeTargets(item).map((episodeId) => ({ episodeId }));
      if (!targets.length) {
        missing(item);
        continue;
      }
      for (const t of targets) {
        const key = t.movieId ? `m${t.movieId}` : `e${t.episodeId}`;
        const prior = merged.get(key);
        if (!prior || better(item, prior.item)) merged.set(key, { item, targets: [t] });
      }
    }

    const now = this.now();
    const write = () => {
      for (const { item, targets } of merged.values()) {
        const target = targets[0]!;
        const where = target.movieId
          ? and(eq(watchProgress.userId, userId), eq(watchProgress.movieId, target.movieId))
          : and(eq(watchProgress.userId, userId), eq(watchProgress.episodeId, target.episodeId!));
        const existing = db.select().from(watchProgress).where(where).get();
        const at = Math.min(item.lastViewedAt ?? now, now);
        const duration = localDuration(target) ?? item.durationSec;
        const watched = item.watched || (duration > 0 && item.positionSec / duration >= COMPLETION_THRESHOLD);
        if (watched) {
          if (existing?.completed && existing.playCount >= Math.max(1, item.playCount)) {
            counts.unchanged += 1;
            continue;
          }
          if (target.movieId) counts.movies += 1;
          else counts.episodes += 1;
          if (dryRun) continue;
          const playCount = Math.max(1, item.playCount, existing?.playCount ?? 0);
          if (existing) {
            db.update(watchProgress)
              .set({
                completed: true,
                // A local resume point newer than the other server's last watch is a second watch: it stays.
                positionSec: existing.updatedAt > at ? existing.positionSec : 0,
                durationSec: existing.durationSec || duration,
                playCount,
                updatedAt: Math.max(existing.updatedAt, at),
              })
              .where(eq(watchProgress.id, existing.id))
              .run();
          } else {
            db.insert(watchProgress).values({ userId, movieId: target.movieId ?? null, episodeId: target.episodeId ?? null, positionSec: 0, durationSec: duration, completed: true, playCount, updatedAt: at }).run();
          }
          continue;
        }
        // Started, not finished: only when Vidalune knows nothing newer.
        if (existing && (existing.completed || existing.updatedAt >= at)) {
          counts.unchanged += 1;
          continue;
        }
        counts.inProgress += 1;
        if (dryRun) continue;
        if (existing) {
          db.update(watchProgress).set({ positionSec: item.positionSec, durationSec: duration || existing.durationSec, updatedAt: at }).where(eq(watchProgress.id, existing.id)).run();
        } else {
          db.insert(watchProgress).values({ userId, movieId: target.movieId ?? null, episodeId: target.episodeId ?? null, positionSec: item.positionSec, durationSec: duration, completed: false, playCount: 0, updatedAt: at }).run();
        }
      }
    };
    if (dryRun) write();
    else db.transaction(() => write());
    return counts;
  }
}

/** Of two reports of the same title: watched beats started, then more plays, then the latest. */
function better(a: SourceItem, b: SourceItem): boolean {
  if (a.watched !== b.watched) return a.watched;
  if (a.playCount !== b.playCount) return a.playCount > b.playCount;
  return (a.lastViewedAt ?? 0) > (b.lastViewedAt ?? 0);
}
