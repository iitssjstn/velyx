import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { episodes, mediaFiles, movies, shows, subtitleDelays, subtitles } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import type { ArrService } from './arr.js';
import type { SettingsService } from './settings.js';
import type { FetchLike } from './tmdb.js';
import { createLogger } from '../logger.js';

const log = createLogger('bazarr');

/** What a viewer can ask Bazarr to do with a subtitle. */
export type ImproveAction = 'search' | 'sync' | 'translate';

/** A subtitle file next to the video that Bazarr knows (it can sync or translate it). */
export interface BazarrSubtitle {
  /** The file name (the same next to the video for Vidalune and for Bazarr). */
  name: string;
  /** The path as Bazarr sees it: what it needs to act on the file. */
  path: string;
  language: string;
  forced: boolean;
  hi: boolean;
}

/** The movie or episode of a file as Bazarr knows it. */
export interface BazarrItem {
  type: 'movie' | 'episode';
  /** Radarr movie id, or Sonarr episode id. */
  id: number;
  /** Sonarr series id (episodes only). */
  seriesId: number | null;
  subtitles: BazarrSubtitle[];
}

export interface BazarrLanguage {
  code: string;
  name: string;
}

export interface ImproveJob {
  action: ImproveAction;
  state: 'running' | 'done' | 'failed';
  /** The language searched for, or translated to. */
  language: string | null;
  /** The file name of the subtitle synced or translated. */
  subtitle: string | null;
  error: string | null;
  /** The subtitle (row id) it made or synced, once done; the player switches to it. */
  result: number | null;
  startedAt: number;
  finishedAt: number | null;
}

const statusSchema = z.object({ data: z.object({ bazarr_version: z.string().max(80).optional() }).passthrough() }).passthrough();
const languagesSchema = z.array(z.object({ name: z.string().max(100), code2: z.string().max(10), enabled: z.boolean().optional() }).passthrough()).max(1000);
const subtitleSchema = z
  .object({
    path: z.string().max(4000).nullable().optional(),
    code2: z.string().max(10).nullable().optional(),
    forced: z.boolean().optional(),
    hi: z.boolean().optional(),
  })
  .passthrough();
const movieListSchema = z.object({ data: z.array(z.object({ radarrId: z.number().int(), subtitles: z.array(subtitleSchema).max(500).optional() }).passthrough()).max(10_000) }).passthrough();
const episodeListSchema = z.object({
  data: z
    .array(
      z
        .object({
          sonarrEpisodeId: z.number().int(),
          sonarrSeriesId: z.number().int().optional(),
          season: z.number().int(),
          episode: z.number().int(),
          subtitles: z.array(subtitleSchema).max(500).optional(),
        })
        .passthrough(),
    )
    .max(20_000),
}).passthrough();

const TIMEOUT_MS = 10_000;
/** How long one action may take in Bazarr (syncing reads the sound of the whole video). */
const ACTION_TIMEOUT_MS: Record<ImproveAction, number> = { search: 5 * 60_000, translate: 15 * 60_000, sync: 30 * 60_000 };
/** How long what Bazarr knows of a title is used before asking again. */
const ITEM_FRESH_MS = 2 * 60_000;
/** How long a finished job stays visible to viewers. */
const JOB_KEPT_MS = 10 * 60_000;
/** Actions Bazarr runs at once for this server (syncing is heavy on a small machine). */
const MAX_RUNNING = 2;
/** How often Vidalune asks Bazarr whether its queued job is done. */
const JOB_POLL_MS = 3_000;
/** How long Vidalune looks for Bazarr's queued job before assuming it already finished. */
const JOB_APPEAR_MS = 20_000;

const bazarrJobsSchema = z
  .object({
    data: z.array(z.object({ job_id: z.number().int(), job_name: z.string().max(2000).nullable().optional(), status: z.string().max(20).nullable().optional() }).passthrough()).max(1000),
  })
  .passthrough();
type BazarrJob = z.infer<typeof bazarrJobsSchema>['data'][number];

/** Bazarr's word for true and false: the subtitle actions only take "True" for true. */
const bazarrBool = (value: boolean) => (value ? 'True' : 'False');

/**
 * Bazarr (optional): administrators set its address and API key; viewers can ask it, from the player,
 * to search a subtitle again, sync one with the sound, or translate one. Bazarr writes the result next
 * to the video, and Vidalune then reads the subtitles of that file again. The key never leaves the server.
 */
export class BazarrService {
  private items = new Map<number, { at: number; item: Promise<BazarrItem | null> }>();
  private languageList: { at: number; list: Promise<BazarrLanguage[]> } | null = null;
  private jobs = new Map<number, ImproveJob>();

  constructor(
    private readonly deps: {
      db: DB;
      settings: SettingsService;
      arr: ArrService;
      fetchImpl?: FetchLike;
      now?: () => number;
      /** How often to ask Bazarr about its queued job (tests make it short). */
      pollMs?: number;
      /** Called once Bazarr finished, so the file's subtitles are read again. */
      onDone?: (fileId: number, job: ImproveJob) => number | null | void | Promise<number | null | void>;
    },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  configured(): boolean {
    const b = this.deps.settings.get().bazarr;
    return Boolean(b.url && b.apiKey);
  }

  safeConfig(): { url: string; hasKey: boolean } {
    const b = this.deps.settings.get().bazarr;
    return { url: b.url, hasKey: Boolean(b.apiKey) };
  }

  /** Forgets what Bazarr said (after its address changed). */
  forget(): void {
    this.items.clear();
    this.languageList = null;
  }

  async test(url: string, apiKey: string): Promise<{ version: string | null }> {
    const parsed = statusSchema.safeParse(await this.call(url, apiKey, 'system/status'));
    if (!parsed.success) throw new HttpError(502, 'Bazarr returned an unexpected status response.');
    return { version: parsed.data.data.bazarr_version ?? null };
  }

  async testSaved(): Promise<{ version: string | null }> {
    const b = this.saved();
    return this.test(b.url, b.apiKey);
  }

  /** The languages set up in Bazarr (all of them when none is chosen there), kept a while. */
  async languages(): Promise<BazarrLanguage[]> {
    if (this.languageList && this.now() - this.languageList.at < ITEM_FRESH_MS * 5) return this.languageList.list;
    const list = (async () => {
      const parsed = languagesSchema.safeParse(await this.get('system/languages'));
      if (!parsed.success) throw new HttpError(502, 'Bazarr returned an unexpected language list.');
      const enabled = parsed.data.filter((l) => l.enabled);
      return (enabled.length ? enabled : parsed.data).map((l) => ({ code: l.code2, name: l.name })).sort((a, b) => a.name.localeCompare(b.name));
    })();
    this.languageList = { at: this.now(), list };
    list.catch(() => (this.languageList = null));
    return list;
  }

  /**
   * The movie or episode of a media file as Bazarr knows it, found through Radarr or Sonarr (Bazarr uses
   * their ids). Null when Radarr/Sonarr are not linked here, or do not have it.
   */
  item(fileId: number): Promise<BazarrItem | null> {
    const hit = this.items.get(fileId);
    if (hit && this.now() - hit.at < ITEM_FRESH_MS) return hit.item;
    const item = this.locate(fileId);
    this.items.set(fileId, { at: this.now(), item });
    item.catch(() => this.items.delete(fileId));
    return item;
  }

  private async locate(fileId: number): Promise<BazarrItem | null> {
    const { db, arr } = this.deps;
    const file = db.select({ movieId: mediaFiles.movieId, episodeId: mediaFiles.episodeId }).from(mediaFiles).where(eq(mediaFiles.id, fileId)).get();
    if (!file) return null;
    if (file.movieId) {
      const movie = db.select({ tmdbId: movies.tmdbId }).from(movies).where(eq(movies.id, file.movieId)).get();
      if (!movie?.tmdbId || !arr.configured('radarr')) return null;
      const radarr = await arr.findItem('radarr', { tmdbId: movie.tmdbId });
      if (!radarr) return null;
      const parsed = movieListSchema.safeParse(await this.get(`movies?${new URLSearchParams([['radarrid[]', String(radarr.id)]])}`));
      if (!parsed.success) throw new HttpError(502, 'Bazarr returned an unexpected movie list.');
      const found = parsed.data.data.find((m) => m.radarrId === radarr.id);
      return found ? { type: 'movie', id: radarr.id, seriesId: null, subtitles: subtitleFiles(found.subtitles) } : null;
    }
    if (file.episodeId) {
      const ep = db
        .select({ season: episodes.seasonNumber, number: episodes.episodeNumber, tmdbId: shows.tmdbId, tvdbId: shows.tvdbId })
        .from(episodes)
        .innerJoin(shows, eq(shows.id, episodes.showId))
        .where(eq(episodes.id, file.episodeId))
        .get();
      if (!ep || !arr.configured('sonarr')) return null;
      const series = await arr.findItem('sonarr', { tmdbId: ep.tmdbId, tvdbId: ep.tvdbId });
      if (!series) return null;
      const parsed = episodeListSchema.safeParse(await this.get(`episodes?${new URLSearchParams([['seriesid[]', String(series.id)]])}`));
      if (!parsed.success) throw new HttpError(502, 'Bazarr returned an unexpected episode list.');
      const found = parsed.data.data.find((e) => e.season === ep.season && e.episode === ep.number);
      return found ? { type: 'episode', id: found.sonarrEpisodeId, seriesId: series.id, subtitles: subtitleFiles(found.subtitles) } : null;
    }
    return null;
  }

  /** What Bazarr is doing (or just did) for a file. */
  /** Finished jobs are only kept a while, so the list of them does not grow with every video ever improved. */
  private prune(): void {
    const now = this.now();
    for (const [fileId, job] of this.jobs) if (job.finishedAt && now - job.finishedAt > JOB_KEPT_MS) this.jobs.delete(fileId);
  }

  /** How many jobs this server remembers (running and recently finished). */
  remembered(): number {
    this.prune();
    return this.jobs.size;
  }

  job(fileId: number): ImproveJob | null {
    const job = this.jobs.get(fileId);
    if (!job) return null;
    if (job.finishedAt && this.now() - job.finishedAt > JOB_KEPT_MS) {
      this.jobs.delete(fileId);
      return null;
    }
    return job;
  }

  /**
   * Starts an action in Bazarr for a file and returns at once; `job` says how it goes. One action per file
   * at a time, and only a few for the whole server.
   */
  async start(fileId: number, request: { action: ImproveAction; language?: string; subtitle?: string }): Promise<ImproveJob> {
    if (!this.configured()) throw new HttpError(409, 'Bazarr is not set up on this server.');
    if (this.job(fileId)?.state === 'running') throw new HttpError(409, 'Bazarr is already working on a subtitle of this video.');
    if ([...this.jobs.values()].filter((j) => j.state === 'running').length >= MAX_RUNNING) throw new HttpError(429, 'Bazarr is busy with other subtitles. Try again in a few minutes.');
    const item = await this.item(fileId);
    if (!item) throw new HttpError(404, 'Bazarr does not know this video. It needs to be in Radarr or Sonarr, linked under Admin → Integrations.');
    const languages = await this.languages();
    const language = request.language ? languages.find((l) => l.code === request.language)?.code : undefined;
    if (request.language && !language) throw new HttpError(400, 'Bazarr does not know that language.');
    const subtitle = request.subtitle ? item.subtitles.find((s) => s.name === request.subtitle) : undefined;
    if (request.subtitle && !subtitle) throw new HttpError(404, 'Bazarr does not know that subtitle file.');

    let resource: string;
    const type = item.type === 'movie' ? 'movie' : 'episode';
    if (request.action === 'search') {
      if (!language) throw new HttpError(400, 'Choose a language to search for.');
      const query = new URLSearchParams({ language, forced: 'False', hi: 'False' });
      if (item.type === 'movie') query.set('radarrid', String(item.id));
      else {
        query.set('seriesid', String(item.seriesId));
        query.set('episodeid', String(item.id));
      }
      resource = `${item.type === 'movie' ? 'movies' : 'episodes'}/subtitles?${query}`;
    } else {
      if (!subtitle) throw new HttpError(400, 'Choose a subtitle file.');
      if (request.action === 'translate' && !language) throw new HttpError(400, 'Choose a language to translate to.');
      if (request.action === 'translate' && language === subtitle.language) throw new HttpError(400, 'The subtitle is already in that language.');
      const query = new URLSearchParams({
        action: request.action,
        language: request.action === 'translate' ? language! : subtitle.language,
        path: subtitle.path,
        type,
        id: String(item.id),
        forced: bazarrBool(subtitle.forced && request.action === 'sync'),
        hi: bazarrBool(subtitle.hi && request.action === 'sync'),
      });
      resource = `subtitles?${query}`;
    }

    const job: ImproveJob = {
      action: request.action,
      state: 'running',
      language: request.action === 'sync' ? null : (language ?? null),
      subtitle: subtitle?.name ?? null,
      error: null,
      result: null,
      startedAt: this.now(),
      finishedAt: null,
    };
    this.prune();
    this.jobs.set(fileId, job);
    const b = this.saved();
    const deadline = this.now() + ACTION_TIMEOUT_MS[request.action];
    const ours = jobMatcher(request.action, subtitle?.path);
    // Searching and translating have the same name in Bazarr for every video: one that was already waiting
    // may be another video's. Only a sync names its subtitle, so only then is a waiting job ours.
    const named = request.action === 'sync' && Boolean(subtitle?.path);
    void (async () => {
      // Bazarr 1.5 and later queue the action and answer at once; older versions answer when it is done.
      const before = await this.bazarrJobs(b);
      await this.call(b.url, b.apiKey, resource, 'PATCH', ACTION_TIMEOUT_MS[request.action]);
      if (before) await this.waitForBazarr(b, Math.max(0, ...before.map((j) => j.job_id)), ours, named, deadline);
    })()
      .then(async () => {
        this.items.delete(fileId);
        // Done once the new subtitle is in the list, so the player that sees "done" can show it.
        try {
          job.result = (await this.deps.onDone?.(fileId, job)) ?? null;
        } catch (err) {
          log.warn(`Could not read the subtitles of file ${fileId} again`, err);
        }
        job.state = 'done';
      })
      .catch((err: unknown) => {
        job.state = 'failed';
        job.error = err instanceof HttpError ? err.message : 'Bazarr could not do it.';
        log.warn(`Bazarr could not ${request.action} a subtitle of file ${fileId}: ${job.error}`);
      })
      .finally(() => {
        job.finishedAt = this.now();
      });
    return job;
  }

  /** Bazarr's job queue, or null when this Bazarr has none (older than 1.5) or does not answer. */
  private async bazarrJobs(b: { url: string; apiKey: string }): Promise<BazarrJob[] | null> {
    try {
      const parsed = bazarrJobsSchema.safeParse(await this.call(b.url, b.apiKey, 'system/jobs'));
      return parsed.success ? parsed.data.data : null;
    } catch {
      return null;
    }
  }

  /**
   * Waits until the job Bazarr queued for this action has finished: the newest job after `after` with a
   * matching name, or (when Bazarr refused a duplicate of a sync, which names its subtitle) a matching one
   * already waiting or running.
   */
  private async waitForBazarr(b: { url: string; apiKey: string }, after: number, ours: (job: BazarrJob) => boolean, named: boolean, deadline: number): Promise<void> {
    const pollMs = this.deps.pollMs ?? JOB_POLL_MS;
    // A few rounds of asking (about 20 seconds).
    const lookUntil = this.now() + Math.min(JOB_APPEAR_MS, pollMs * 7);
    let tracked: number | null = null;
    for (;;) {
      const jobs = await this.bazarrJobs(b);
      if (!jobs) return;
      if (tracked === null) {
        const fresh = jobs.filter((j) => j.job_id > after && ours(j)).sort((x, y) => x.job_id - y.job_id)[0];
        const waiting = named ? jobs.find((j) => ours(j) && (j.status === 'pending' || j.status === 'running')) : undefined;
        tracked = (fresh ?? waiting)?.job_id ?? null;
        // Not found: it finished and left the short list of finished jobs, or Bazarr ran it right away.
        if (tracked === null && this.now() >= lookUntil) return;
      }
      if (tracked !== null) {
        const job = jobs.find((j) => j.job_id === tracked);
        if (!job || job.status === 'completed') return;
        if (job.status === 'failed') throw new HttpError(502, 'Bazarr could not do it. Its log says why.');
      }
      if (this.now() >= deadline) throw new HttpError(502, 'Bazarr did not finish in time. Try again later.');
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }

  private saved(): { url: string; apiKey: string } {
    const b = this.deps.settings.get().bazarr;
    if (!b.url || !b.apiKey) throw new HttpError(409, 'Bazarr is not set up on this server.');
    return b;
  }

  private get(resource: string): Promise<unknown> {
    const b = this.saved();
    return this.call(b.url, b.apiKey, resource);
  }

  private async call(baseUrl: string, apiKey: string, resource: string, method = 'GET', timeoutMs = TIMEOUT_MS): Promise<unknown> {
    const url = new URL(baseUrl);
    const [pathname, query] = resource.split('?');
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/${pathname}`;
    if (query) url.search = query;
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), {
        method,
        headers: { 'X-API-KEY': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? 'Bazarr did not answer in time. Try again later.' : 'Could not reach Bazarr. Check its address.');
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(502, 'Bazarr refused the API key. Check the key in its settings.');
    if (response.status === 404 && method === 'GET') throw new HttpError(502, 'Could not find the Bazarr API. Check its address and URL base.');
    if (!response.ok) {
      // Bazarr says what went wrong (no subtitle found, no translator, …).
      let why = '';
      try {
        why = (await response.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      } catch {
        /* no reason given */
      }
      throw new HttpError(502, why ? `Bazarr: ${why}` : `Bazarr returned an error (${response.status}).`);
    }
    if (response.status === 204 || method !== 'GET') return null;
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'Bazarr returned an invalid response.');
    }
  }
}

/** Recognises the job Bazarr queues for an action by the name it gives it. */
function jobMatcher(action: ImproveAction, subtitlePath: string | undefined): (job: BazarrJob) => boolean {
  return (job) => {
    const name = job.job_name ?? '';
    if (action === 'search') return name.startsWith('Searching subtitles');
    if (action === 'translate') return name.startsWith('Translating from');
    return name.startsWith('Syncing ') && (!subtitlePath || name.includes(subtitlePath));
  };
}

/** The subtitle files of a title in Bazarr (those inside the video have no path and are left out). */
function subtitleFiles(list: z.infer<typeof subtitleSchema>[] | undefined): BazarrSubtitle[] {
  return (list ?? [])
    .filter((s): s is typeof s & { path: string; code2: string } => !!s.path && !!s.code2)
    .map((s) => ({ name: baseName(s.path), path: s.path, language: s.code2, forced: !!s.forced, hi: !!s.hi }));
}

/** The file name of a path from Linux or Windows (Bazarr may run on either). */
export function baseName(p: string): string {
  return path.win32.basename(p);
}

/** Forgets the correction viewers saved for a subtitle next to a file (found by its file name). */
export function forgetSubtitleDelay(db: DB, fileId: number, fileName: string): void {
  const row = db
    .select({ id: subtitles.id, path: subtitles.path })
    .from(subtitles)
    .where(eq(subtitles.mediaFileId, fileId))
    .all()
    .find((s) => baseName(s.path) === fileName);
  if (row) db.delete(subtitleDelays).where(and(eq(subtitleDelays.mediaFileId, fileId), eq(subtitleDelays.subtitleKey, `ext-${row.id}`))).run();
}

/**
 * Which subtitle a finished job made: for a sync the one synced; otherwise one that was not there before
 * (`before`: the row ids before the rescan), else the newest in the language asked for (Bazarr may write
 * over a file that was already there).
 */
export function improvedSubtitle(db: DB, fileId: number, job: ImproveJob, before: Set<number>): number | null {
  const rows = db.select({ id: subtitles.id, path: subtitles.path, language: subtitles.language }).from(subtitles).where(eq(subtitles.mediaFileId, fileId)).all();
  if (job.action === 'sync') return rows.find((s) => baseName(s.path) === job.subtitle)?.id ?? null;
  const fresh = rows.filter((s) => !before.has(s.id)).sort((a, b) => b.id - a.id);
  if (fresh.length) return fresh[0].id;
  const lang = job.language?.toLowerCase();
  const same = rows.filter((s) => lang && (s.language?.toLowerCase().startsWith(lang) || baseName(s.path).toLowerCase().includes(`.${lang}.`))).sort((a, b) => b.id - a.id);
  return same[0]?.id ?? null;
}

/** The ids of a file's subtitles now. */
export function subtitleIds(db: DB, fileId: number): Set<number> {
  return new Set(db.select({ id: subtitles.id }).from(subtitles).where(eq(subtitles.mediaFileId, fileId)).all().map((s) => s.id));
}
