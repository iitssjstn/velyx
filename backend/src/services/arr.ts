import { z } from 'zod';
import { HttpError } from '../http-error.js';
import type { SettingsService } from './settings.js';
import type { FetchLike } from './tmdb.js';
import { downloadProgress, type Download } from './seerr.js';

export type ArrServiceName = 'sonarr' | 'radarr';
type QueueRecord = z.infer<typeof queueSchema>['records'][number];

export interface ArrItem {
  id: number;
  title: string;
  year: number | null;
  monitored: boolean;
  status: string | null;
  tmdbId: number | null;
  tvdbId: number | null;
  /** The name in the address of its page in Sonarr or Radarr. */
  titleSlug: string | null;
}

const itemSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().trim().min(1).max(500),
  year: z.number().int().nullable().optional(),
  monitored: z.boolean().optional(),
  status: z.string().max(80).nullable().optional(),
  tmdbId: z.number().int().nullable().optional(),
  tvdbId: z.number().int().nullable().optional(),
  titleSlug: z.string().max(500).nullable().optional(),
});
const episodeSchema = z.array(z.object({ id: z.number().int().positive(), seasonNumber: z.number().int(), episodeNumber: z.number().int() })).max(20_000);
const seasonEpisodesSchema = z
  .array(z.object({ id: z.number().int().positive(), seasonNumber: z.number().int(), episodeNumber: z.number().int(), monitored: z.boolean().optional(), hasFile: z.boolean().optional() }).passthrough())
  .max(5000);
const itemsSchema = z.array(itemSchema).max(10_000);
const statusSchema = z.object({ version: z.string().max(80).optional() });
const profilesSchema = z.array(z.object({ id: z.number().int().positive(), name: z.string().max(200) })).max(500);
const foldersSchema = z.array(z.object({ id: z.number().int().positive(), path: z.string().max(1000), freeSpace: z.number().nullable().optional() })).max(500);
const fullItemSchema = z.object({ id: z.number().int().positive(), monitored: z.boolean().optional(), hasFile: z.boolean().optional() }).passthrough();
const seriesSeasonsSchema = z.object({ id: z.number().int().positive(), monitored: z.boolean().optional(), seasons: z.array(z.object({ seasonNumber: z.number().int(), monitored: z.boolean() }).passthrough()).max(1000) }).passthrough();
const queueSchema = z.object({
  records: z
    .array(
      z.object({
        id: z.number().int().positive().optional(),
        movieId: z.number().int().nullable().optional(),
        seriesId: z.number().int().nullable().optional(),
        size: z.number().nullable().optional(),
        sizeleft: z.number().nullable().optional(),
        status: z.string().max(80).nullable().optional(),
        trackedDownloadStatus: z.string().max(80).nullable().optional(),
        estimatedCompletionTime: z.string().max(80).nullable().optional(),
        seasonNumber: z.number().int().nullable().optional(),
        episodeId: z.number().int().nullable().optional(),
        episode: z.object({ seasonNumber: z.number().int().optional(), episodeNumber: z.number().int().optional() }).nullable().optional(),
      }),
    )
    .max(5000),
});
/** How long the queue of Sonarr or Radarr is used before asking again. */
const QUEUE_FRESH_MS = 15_000;
/** How long the list of what Sonarr or Radarr have is used before asking again. */
const LIST_FRESH_MS = 60_000;

/**
 * Where Sonarr is with an episode that is not on the server: fetching it now (with how far), looking
 * for it (it is followed), or not following it (it will not come by itself).
 */
export type EpisodeFetch = { state: 'fetching'; download: Download } | { state: 'wanted' } | { state: 'unmonitored' };

export interface ArrChoice {
  id: number;
  name: string;
}
export interface ArrFolder {
  path: string;
  freeSpace: number | null;
}
const TIMEOUT_MS = 8000;

export function normalizeArrUrl(value: string, name = 'Sonarr/Radarr'): string {
  const input = value.trim();
  if (!input) return '';
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new HttpError(400, `Enter the full ${name} address, including http:// or https://.`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) {
    throw new HttpError(400, 'Use an http:// or https:// address without a username, password, query, or fragment.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/$/, '');
}

/** A bare name such as `sonarr`: in Docker the name of a container, which only other containers can look up. */
export function isContainerHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host !== '' && host !== 'localhost' && !host.includes('.') && !host.includes(':') && !host.startsWith('[');
}

/**
 * Where a browser opens Sonarr or Radarr. The browser address when the administrator set one; else the
 * address Vidalune uses, unless that is a container name (`http://sonarr:8989`), which no browser can open.
 * Then the host the browser reached Vidalune at, with the port of the service (Docker publishes it there
 * by default). Through vidalune.com that host says nothing about the home network: null, no broken link.
 */
export function browserBase(config: { url: string; webUrl?: string }, requestHost?: string | null): string | null {
  if (config.webUrl) return config.webUrl;
  if (!config.url) return null;
  let url: URL;
  try {
    url = new URL(config.url);
  } catch {
    return null;
  }
  if (!isContainerHost(url.hostname)) return config.url;
  const host = (requestHost ?? '').trim().toLowerCase();
  if (!host || host === 'vidalune.com' || host.endsWith('.vidalune.com')) return null;
  try {
    url.hostname = host;
  } catch {
    return null;
  }
  if (url.hostname !== host && url.hostname !== host.replace(/^\[|\]$/g, '')) return null;
  return url.toString().replace(/\/$/, '');
}

/** Talks to Sonarr/Radarr only from the server; browser clients never receive the API key. */
/** `/series/<slug>` in Sonarr, `/movie/<slug>` in Radarr, under the address the browser uses. */
export function arrPageUrl(service: ArrServiceName, base: string, titleSlug: string): string {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${service === 'sonarr' ? 'series' : 'movie'}/${encodeURIComponent(titleSlug)}`;
  url.search = '';
  url.hash = '';
  return url.toString();
}

export class ArrService {
  private lists = new Map<ArrServiceName, { at: number; items: Promise<ArrItem[]> }>();
  private queues = new Map<ArrServiceName, { at: number; queue: Promise<QueueRecord[]> }>();
  private seasonStates = new Map<string, { at: number; states: Promise<Map<number, EpisodeFetch>> }>();

  constructor(private readonly deps: { settings: SettingsService; fetchImpl?: FetchLike; now?: () => number }) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** What Sonarr or Radarr have, kept a minute (for where requests stand). Forgotten after adding. */
  cachedList(service: ArrServiceName): Promise<ArrItem[]> {
    const hit = this.lists.get(service);
    if (hit && this.now() - hit.at < LIST_FRESH_MS) return hit.items;
    const items = this.list(service);
    this.lists.set(service, { at: this.now(), items });
    items.catch(() => this.lists.delete(service));
    return items;
  }

  forget(): void {
    this.lists.clear();
    this.queues.clear();
    this.seasonStates.clear();
  }

  async qualityProfiles(service: ArrServiceName): Promise<ArrChoice[]> {
    const parsed = profilesSchema.safeParse(await this.saved(service, 'qualityprofile'));
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    return parsed.data.map((p) => ({ id: p.id, name: p.name }));
  }

  async rootFolders(service: ArrServiceName): Promise<ArrFolder[]> {
    const parsed = foldersSchema.safeParse(await this.saved(service, 'rootfolder'));
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    return parsed.data.map((f) => ({ path: f.path, freeSpace: f.freeSpace ?? null }));
  }

  /**
   * Radarr fetches this movie: added with the chosen profile and folder and searched for, or, when
   * Radarr has it already but does not look for it, looked for again.
   */
  async addMovie(movie: { tmdbId: number; title: string; year: number | null }, target: { qualityProfileId: number; rootFolder: string }): Promise<void> {
    const existing = (await this.list('radarr')).find((i) => i.tmdbId === movie.tmdbId);
    if (existing) {
      if (!existing.monitored) {
        const full = fullItemSchema.parse(await this.saved('radarr', `movie/${existing.id}`));
        await this.saved('radarr', `movie/${existing.id}`, 'PUT', { ...full, monitored: true });
      }
      await this.saved('radarr', 'command', 'POST', { name: 'MoviesSearch', movieIds: [existing.id] });
    } else {
      await this.saved('radarr', 'movie', 'POST', {
        title: movie.title,
        year: movie.year ?? undefined,
        tmdbId: movie.tmdbId,
        qualityProfileId: target.qualityProfileId,
        rootFolderPath: target.rootFolder,
        minimumAvailability: 'released',
        monitored: true,
        addOptions: { searchForMovie: true },
      });
    }
    this.lists.delete('radarr');
  }

  async lookupSeriesId(title: string, year: number | null, tmdbId: number): Promise<number | null> {
    if (!title.trim() || !year) return null;
    const rows = await this.saved('sonarr', `series/lookup?term=${encodeURIComponent(title.trim())}`);
    return matchSonarrSeries(rows, title, year, tmdbId);
  }

  /**
   * Sonarr fetches these seasons of a show: added with only those seasons looked for, or, when Sonarr
   * has the show already, those seasons looked for too (the others stay as they are).
   */
  async addSeries(
    show: { tvdbId: number; title: string; year: number | null; seasons: number[]; anime?: boolean },
    wanted: number[],
    target: { qualityProfileId: number; rootFolder: string },
  ): Promise<void> {
    const want = new Set(wanted);
    const existing = (await this.list('sonarr')).find((i) => i.tvdbId === show.tvdbId);
    if (existing) {
      const full = seriesSeasonsSchema.parse(await this.saved('sonarr', `series/${existing.id}`));
      const seasons = full.seasons.map((x) => ({ ...x, monitored: x.monitored || want.has(x.seasonNumber) }));
      for (const n of want) if (!seasons.some((x) => x.seasonNumber === n)) seasons.push({ seasonNumber: n, monitored: true });
      await this.saved('sonarr', `series/${existing.id}`, 'PUT', { ...full, monitored: true, seasons });
      await this.saved('sonarr', 'command', 'POST', { name: 'SeriesSearch', seriesId: existing.id });
    } else {
      const all = [...new Set([...show.seasons, ...want])].sort((a, b) => a - b);
      // Sonarr 3 needs a language profile (Sonarr 4 has none and ignores it).
      let languageProfileId: number | undefined;
      try {
        languageProfileId = (await this.qualityLike('sonarr', 'languageprofile'))[0]?.id;
      } catch {
        /* Sonarr 4 */
      }
      await this.saved('sonarr', 'series', 'POST', {
        title: show.title,
        year: show.year ?? undefined,
        tvdbId: show.tvdbId,
        qualityProfileId: target.qualityProfileId,
        ...(languageProfileId ? { languageProfileId } : {}),
        rootFolderPath: target.rootFolder,
        seasonFolder: true,
        // Anime: Sonarr numbers its episodes the way anime releases do (absolute), so none are missed.
        seriesType: show.anime ? 'anime' : 'standard',
        monitored: true,
        seasons: all.map((n) => ({ seasonNumber: n, monitored: want.has(n) })),
        addOptions: { ignoreEpisodesWithFiles: true, searchForMissingEpisodes: true },
      });
    }
    this.lists.delete('sonarr');
  }

  /**
   * How far fetching an item of Sonarr or Radarr is (by its id there), from their download queue,
   * kept a few seconds; null when nothing of it is in the queue.
   */
  async progress(service: ArrServiceName, itemId: number): Promise<Download | null> {
    const records = (await this.queue(service)).filter((r) => (service === 'radarr' ? r.movieId : r.seriesId) === itemId);
    return downloadOf(records);
  }

  /** The queue of Sonarr or Radarr, kept a few seconds. */
  private queue(service: ArrServiceName): Promise<QueueRecord[]> {
    let hit = this.queues.get(service);
    if (!hit || this.now() - hit.at > QUEUE_FRESH_MS) {
      const queue = this.fetchQueue(service);
      hit = { at: this.now(), queue };
      this.queues.set(service, hit);
      queue.catch(() => this.queues.delete(service));
    }
    return hit.queue;
  }

  /**
   * Per episode number of a season of a Sonarr series: fetching (from the queue), followed or not.
   * Episodes Sonarr already has a file for are left out. Kept a few seconds per season.
   */
  async episodeStates(series: ArrItem, seasonNumber: number): Promise<Map<number, EpisodeFetch>> {
    const key = `${series.id}:${seasonNumber}`;
    let hit = this.seasonStates.get(key);
    if (!hit || this.now() - hit.at > QUEUE_FRESH_MS) {
      const states = this.loadEpisodeStates(series, seasonNumber);
      hit = { at: this.now(), states };
      this.seasonStates.set(key, hit);
      states.catch(() => this.seasonStates.delete(key));
      if (this.seasonStates.size > 200) this.seasonStates.delete(this.seasonStates.keys().next().value!);
    }
    return hit.states;
  }

  private async loadEpisodeStates(series: ArrItem, seasonNumber: number): Promise<Map<number, EpisodeFetch>> {
    const parsed = seasonEpisodesSchema.safeParse(await this.saved('sonarr', `episode?seriesId=${series.id}&seasonNumber=${seasonNumber}`));
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    const queue = (await this.queue('sonarr')).filter((r) => r.seriesId === series.id);
    const out = new Map<number, EpisodeFetch>();
    for (const e of parsed.data) {
      if (e.seasonNumber !== seasonNumber) continue;
      const records = queue.filter((r) => r.episodeId === e.id || (r.episode?.seasonNumber === seasonNumber && r.episode?.episodeNumber === e.episodeNumber));
      const download = records.length ? downloadOf(records) : null;
      if (download) out.set(e.episodeNumber, { state: 'fetching', download });
      else if (e.hasFile) continue;
      else out.set(e.episodeNumber, series.monitored && e.monitored ? { state: 'wanted' } : { state: 'unmonitored' });
    }
    return out;
  }

  private async fetchQueue(service: ArrServiceName): Promise<QueueRecord[]> {
    const query = service === 'sonarr' ? 'queue?page=1&pageSize=1000&includeEpisode=true' : 'queue?page=1&pageSize=1000';
    const parsed = queueSchema.safeParse(await this.saved(service, query));
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    return parsed.data.records;
  }

  private async qualityLike(service: ArrServiceName, resource: string): Promise<ArrChoice[]> {
    const parsed = profilesSchema.safeParse(await this.saved(service, resource));
    if (!parsed.success) return [];
    return parsed.data;
  }

  /** A call with the saved address and key. */
  private async saved(service: ArrServiceName, resource: string, method = 'GET', body?: unknown): Promise<unknown> {
    const config = this.deps.settings.get()[service];
    if (!config.url || !config.apiKey) throw new HttpError(409, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} is not configured.`);
    return this.call(service, config.url, config.apiKey, resource, method, body);
  }

  configured(service: ArrServiceName): boolean {
    const value = this.deps.settings.get()[service];
    return Boolean(value.url && value.apiKey);
  }

  /** `opensAt`: where the Open button goes for the browser that asked (`requestHost`); null when unknown. */
  safeConfig(service: ArrServiceName, requestHost?: string | null): { url: string; hasKey: boolean; webUrl: string; opensAt: string | null } {
    const value = this.deps.settings.get()[service];
    return { url: value.url, hasKey: Boolean(value.apiKey), webUrl: value.webUrl ?? '', opensAt: browserBase(value, requestHost) };
  }

  /** Where a browser that reached Vidalune at `requestHost` opens Sonarr or Radarr (see `browserBase`). */
  browserUrl(service: ArrServiceName, requestHost?: string | null): string | null {
    return browserBase(this.deps.settings.get()[service], requestHost);
  }

  /**
   * The page of a series in Sonarr or a movie in Radarr, for the title here (by its TMDB or TVDB id);
   * null when it is not in there. Uses the list of the last minute, so opening a menu stays quick.
   */
  async pageOf(service: ArrServiceName, ids: { tmdbId: number | null; tvdbId?: number | null }, requestHost?: string | null): Promise<string | null> {
    const base = this.browserUrl(service, requestHost);
    if (!base || !this.configured(service) || (!ids.tmdbId && !ids.tvdbId)) return null;
    const items = await this.cachedList(service);
    const item = items.find((i) => (ids.tvdbId && i.tvdbId === ids.tvdbId) || (ids.tmdbId && i.tmdbId === ids.tmdbId));
    if (!item?.titleSlug) return null;
    return arrPageUrl(service, base, item.titleSlug);
  }

  async test(service: ArrServiceName, url: string, apiKey: string): Promise<{ version: string | null }> {
    const data = await this.call(service, url, apiKey, 'system/status');
    const parsed = statusSchema.safeParse(data);
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected status response.');
    return { version: parsed.data.version ?? null };
  }

  async testSaved(service: ArrServiceName): Promise<{ version: string | null }> {
    const config = this.deps.settings.get()[service];
    if (!config.url || !config.apiKey) throw new HttpError(409, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} is not configured.`);
    return this.test(service, config.url, config.apiKey);
  }

  async list(service: ArrServiceName): Promise<ArrItem[]> {
    const config = this.deps.settings.get()[service];
    if (!config.url || !config.apiKey) throw new HttpError(409, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} is not configured.`);
    const data = await this.call(service, config.url, config.apiKey, service === 'sonarr' ? 'series' : 'movie');
    const parsed = itemsSchema.safeParse(data);
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    return parsed.data.map((item) => ({ id: item.id, title: item.title, year: item.year ?? null, monitored: item.monitored ?? false, status: item.status ?? null, tmdbId: item.tmdbId ?? null, tvdbId: item.tvdbId ?? null, titleSlug: item.titleSlug ?? null }));
  }

  async remove(service: ArrServiceName, id: number, deleteFiles: boolean): Promise<void> {
    const config = this.deps.settings.get()[service];
    if (!config.url || !config.apiKey) throw new HttpError(409, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} is not configured.`);
    const resource = service === 'sonarr' ? 'series' : 'movie';
    const exclusion = service === 'sonarr' ? 'addImportListExclusion' : 'addImportExclusion';
    const query = new URLSearchParams({ deleteFiles: String(deleteFiles), [exclusion]: 'false' });
    await this.call(service, config.url, config.apiKey, `${resource}/${id}?${query}`, 'DELETE');
  }

  /** The Sonarr series or Radarr movie for a title here, by its TMDB (or TVDB) id; null when it is not there. */
  async findItem(service: ArrServiceName, ids: { tmdbId: number | null; tvdbId?: number | null }): Promise<ArrItem | null> {
    if (!ids.tmdbId && !ids.tvdbId) return null;
    const items = await this.list(service);
    return items.find((i) => (ids.tvdbId && i.tvdbId === ids.tvdbId) || (ids.tmdbId && i.tmdbId === ids.tmdbId)) ?? null;
  }

  /**
   * Stops Sonarr looking for some episodes of a series again (a season or an episode deleted here),
   * so it does not download them once more. Returns how many it unmonitored.
   */
  async unmonitorEpisodes(seriesId: number, pick: (seasonNumber: number, episodeNumber: number) => boolean): Promise<number> {
    const config = this.deps.settings.get().sonarr;
    if (!config.url || !config.apiKey) throw new HttpError(409, 'Sonarr is not configured.');
    const parsed = episodeSchema.safeParse(await this.call('sonarr', config.url, config.apiKey, `episode?seriesId=${seriesId}`));
    if (!parsed.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
    const episodeIds = parsed.data.filter((e) => pick(e.seasonNumber, e.episodeNumber)).map((e) => e.id);
    if (episodeIds.length) await this.call('sonarr', config.url, config.apiKey, 'episode/monitor', 'PUT', { episodeIds, monitored: false });
    return episodeIds.length;
  }

  /**
   * Stops what Radarr or Sonarr fetch for a cancelled request: its downloads leave the queue and the
   * download client (not blocklisted), and the movie or the asked seasons (`seasons`, null = all) are
   * no longer followed, so nothing is searched again. A movie or series with nothing on disk yet
   * leaves Radarr/Sonarr altogether. What is on disk stays. Null when they do not have the title.
   */
  async withdraw(service: ArrServiceName, ids: { tmdbId: number | null; tvdbId?: number | null }, seasons: number[] | null): Promise<{ downloads: number; removed: boolean } | null> {
    const item = await this.findItem(service, ids);
    if (!item) return null;
    const inSeason = (n: number | null | undefined) => seasons === null || (n !== null && n !== undefined && seasons.includes(n));
    const queue = (await this.fetchQueue(service)).filter((r) => (service === 'radarr' ? r.movieId === item.id : r.seriesId === item.id && inSeason(r.episode?.seasonNumber ?? r.seasonNumber)));
    const queueIds = [...new Set(queue.map((r) => r.id).filter((id): id is number => id !== undefined))];
    for (const id of queueIds) await this.saved(service, `queue/${id}?removeFromClient=true&blocklist=false`, 'DELETE');
    let removed = false;
    if (service === 'radarr') {
      const full = fullItemSchema.safeParse(await this.saved('radarr', `movie/${item.id}`));
      if (!full.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
      if (!full.data.hasFile) {
        await this.remove('radarr', item.id, false);
        removed = true;
      } else if (full.data.monitored) await this.saved('radarr', `movie/${item.id}`, 'PUT', { ...full.data, monitored: false });
    } else {
      const episodes = seasonEpisodesSchema.safeParse(await this.saved('sonarr', `episode?seriesId=${item.id}`));
      const series = seriesSeasonsSchema.safeParse(await this.saved('sonarr', `series/${item.id}`));
      if (!episodes.success || !series.success) throw new HttpError(502, 'Sonarr/Radarr returned an unexpected library response.');
      const seasonsLeft = series.data.seasons.map((x) => ({ ...x, monitored: x.monitored && !inSeason(x.seasonNumber) }));
      const anyFile = episodes.data.some((e) => e.hasFile);
      if (!anyFile && !seasonsLeft.some((x) => x.monitored && x.seasonNumber > 0)) {
        await this.remove('sonarr', item.id, false);
        removed = true;
      } else {
        const episodeIds = episodes.data.filter((e) => inSeason(e.seasonNumber) && !e.hasFile && e.monitored !== false).map((e) => e.id);
        if (episodeIds.length) await this.saved('sonarr', 'episode/monitor', 'PUT', { episodeIds, monitored: false });
        await this.saved('sonarr', `series/${item.id}`, 'PUT', { ...series.data, seasons: seasonsLeft });
      }
    }
    this.forget();
    return { downloads: queueIds.length, removed };
  }

  private async call(service: ArrServiceName, baseUrl: string, apiKey: string, resource: string, method = 'GET', body?: unknown): Promise<unknown> {
    const name = service === 'sonarr' ? 'Sonarr' : 'Radarr';
    const url = new URL(baseUrl);
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/v3/${resource.split('?')[0]}`;
    const query = resource.split('?')[1];
    if (query) url.search = query;
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), {
        method,
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? `${name} did not answer in time. Try again later.` : `Could not reach ${name}. Check its address.`);
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(502, `${name} refused the API key. Check the key in its settings.`);
    if (response.status === 404) throw new HttpError(502, `Could not find the ${name} API. Check its address and URL base path.`);
    if (response.status === 400) {
      // Sonarr/Radarr say what is wrong with what was sent (such as a folder that does not exist).
      let why = '';
      try {
        const data = (await response.json()) as unknown;
        const list = Array.isArray(data) ? data : [data];
        why = list.map((x) => (x && typeof x === 'object' && 'errorMessage' in x ? String((x as { errorMessage: unknown }).errorMessage) : '')).filter(Boolean).join(' ').slice(0, 300);
      } catch {
        /* no reason given */
      }
      throw new HttpError(502, why ? `${name} refused it: ${why}` : `${name} returned an error (400).`);
    }
    if (!response.ok) throw new HttpError(502, `${name} returned an error (${response.status}).`);
    if (response.status === 204 || method !== 'GET') return null;
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, `${name} returned an invalid response.`);
    }
  }
}
/** One download from queue records of Sonarr or Radarr. */
function downloadOf(records: QueueRecord[]): Download | null {
  return downloadProgress(records.map((r) => ({ size: r.size ?? undefined, sizeLeft: r.sizeleft ?? undefined, status: (r.trackedDownloadStatus === 'warning' || r.trackedDownloadStatus === 'error' ? 'warning' : r.status) ?? undefined, estimatedCompletionTime: r.estimatedCompletionTime ?? undefined, episode: { seasonNumber: r.episode?.seasonNumber ?? r.seasonNumber ?? undefined } })));
}

export function matchSonarrSeries(rows: unknown, title: string, year: number, tmdbId: number): number | null {
  if (!Array.isArray(rows)) return null;
  const ids = new Set<number>();
  const key = title.trim().toLowerCase();
  for (const row of rows) {
    if (typeof row?.title !== 'string' || row.title.trim().toLowerCase() !== key || row.year !== year) continue;
    if (row.tmdbId && row.tmdbId !== tmdbId) continue;
    if (Number.isSafeInteger(row.tvdbId) && row.tvdbId > 0) ids.add(row.tvdbId);
  }
  return ids.size === 1 ? [...ids][0]! : null;
}
