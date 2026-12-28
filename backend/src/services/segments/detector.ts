import os from 'node:os';
import { spawn } from 'node:child_process';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DB } from '../../db/client.js';
import { episodes, episodeSegments, libraries, mediaFiles, movies, movieSegments, segmentFingerprints, segmentReferences, shows } from '../../db/schema.js';
import { createLogger } from '../../logger.js';
import { FRAME_SEC, longestCommonSegment, SAMPLE_RATE, type Fingerprint } from './fingerprint.js';
import { inlineFingerprintRunner, inlineSeasonRunner, type FingerprintRunner, type SeasonRunner } from './season-runner.js';
import { DETECTION_VERSION, OUTSIDE_WHEN_FEWER, PREVIOUS_SEASON_SOURCES, RECAP_SOURCES, headWindow, tailWindow, wideTailStart, type Detection, type EpisodeAudio, type References } from './detect.js';
import { diagnoseSeason, type SeasonDiagnosis } from './diagnose.js';
import { chapterSegments, type ChapterSegments } from './chapters.js';
import { creditsLeadIn, cutNear, findCredits, isTitleLeadIn, pictureEdge, pictureIntro, refineStart, type FrameStats, type VisualCredits } from './visual.js';
import type { ChapterReader, FrameReader } from './readers.js';
import { MOVIE_DETECTION_VERSION, MOVIE_MIN_SEC, movieCredits, movieTailWindow } from './movie-credits.js';
import { overridesFor, sharedFor, sharedReferences, type SharedProfile } from './shared.js';
import { LOCAL_ONLY } from '../../playback/local-input.js';

const log = createLogger('segments');

/** Reads `duration` seconds of the first audio track from `start`, as 5512 Hz mono 16-bit PCM. */
export type AudioReader = (file: string, start: number, duration: number) => Promise<Int16Array>;

/** Decodes audio with FFmpeg at the lowest CPU priority; video is never decoded. */
export function ffmpegAudioReader(ffmpegPath: string): AudioReader {
  return (file, start, duration) =>
    new Promise((resolve, reject) => {
      const args = ['-nostdin', '-v', 'error', '-ss', start.toFixed(3), '-t', duration.toFixed(3), ...LOCAL_ONLY, '-i', file, '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1'];
      const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      try {
        if (child.pid) os.setPriority(child.pid, 19);
      } catch {
        /* not allowed on this system: runs at normal priority */
      }
      const chunks: Buffer[] = [];
      let err = '';
      const timer = setTimeout(() => child.kill('SIGKILL'), 5 * 60 * 1000);
      child.stdout.on('data', (c: Buffer) => chunks.push(c));
      child.stderr.on('data', (c: Buffer) => {
        if (err.length < 2000) err += c.toString();
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || `FFmpeg exited with code ${code}`));
        const buf = Buffer.concat(chunks);
        const pcm = new Int16Array(buf.length >> 1);
        for (let i = 0; i < pcm.length; i++) pcm[i] = buf.readInt16LE(i * 2);
        resolve(pcm);
      });
    });
}

export interface DetectorHooks {
  /** Detection is switched on in the server settings. */
  enabled: () => boolean;
  /** Also look at the picture for end credits (decodes keyframes of the last minutes). */
  video?: () => boolean;
  /**
   * Detection waits while this says so: a scan runs, or people are watching and the machine is
   * busy. Watching alone does not stop it: it then goes slower (see `pace`).
   */
  busy: () => 'playback' | 'scan' | null;
  /** A pause (ms) after each file read, so playback always comes first (e.g. while someone watches). */
  pace?: () => number;
  /** How often a waiting job looks again (default 30 s). */
  retryMs?: number;
  /** Where a season is calculated (default: on this thread; the server uses a worker thread). */
  runSeason?: SeasonRunner;
  /** Where audio is fingerprinted (default: on this thread; the server uses the worker thread). */
  fingerprint?: FingerprintRunner;
  /** Shared detection (optional): other servers' results for a season, and reporting ours. */
  shared?: {
    profile(showId: number, seasonNumber: number): Promise<SharedProfile | null>;
    report(showId: number, seasonNumber: number): Promise<void>;
  };
}

interface SeasonJob {
  showId: number;
  seasonNumber: number;
  /** Analyse these episodes even when they already have a result (an admin asked). */
  force: Set<number>;
}

export interface DetectorStatus {
  enabled: boolean;
  state: 'idle' | 'running' | 'waiting' | 'disabled';
  waitingFor: 'playback' | 'scan' | null;
  running: { showId: number; showTitle: string; seasonNumber: number; done: number; total: number } | null;
  /** The movie being looked at for its credits. */
  runningMovie: { movieId: number; title: string } | null;
  queuedSeasons: number;
  queuedMovies: number;
  /** Movies: credits from their chapters or the picture. */
  movies: { total: number; analyzed: number; credits: number; pending: number; errors: number; manual: number };
  counts: {
    episodes: number;
    analyzed: number;
    recaps: number;
    intros: number;
    credits: number;
    pending: number;
    errors: number;
    manual: number;
    lowConfidence: number;
    /** Shared detection: episodes with a part taken from other servers, and results others agree with. */
    fromShared: number;
    /** Episodes with a part set by a correction on vidalune.com. */
    central: number;
    confirmed: number;
  };
  version: number;
}

interface EpisodeFile {
  episodeId: number;
  showId: number;
  seasonNumber: number;
  episodeNumber: number;
  fileId: number;
  path: string;
  size: number;
  duration: number;
}

interface MovieFile {
  movieId: number;
  fileId: number;
  path: string;
  size: number;
  duration: number;
}

const MAX_REFERENCES = 3;
/** Format of the stored fingerprints (bump when the fingerprint itself changes). */
const FINGERPRINT_VERSION = 1;
/** How credits are found in the picture (bump to look again without reading the audio again). */
const EXTRAS_VERSION = 3;
/** Seconds of picture read on either side of an intro edge to place it by the picture. */
const EDGE_WINDOW_SEC = 6;
/** Other episodes whose picture an intro edge is compared with. */
const EDGE_PEERS = 2;
/** A recap's edge moves to a cut at most this far from where the audio put it. */
const RECAP_EDGE_SEC = 3;
/** A title card or black before the first recap clip, up to this long, belongs to the recap. */
const TITLE_LEAD_IN_SEC = 45;

/** Credits that play from (almost) the first second of the closing part started before it. */
const AT_TAIL_START_SEC = 3;
/** The opening looked at for an intro that only the picture shares, and how many episodes it is compared with. */
const PICTURE_OPENING_SEC = 600;
const PICTURE_PEERS = 3;
/** Text within this of the first frame of the closing part was there before it (keyframes lie seconds apart). */
const AT_PICTURE_START_SEC = 12;

const toWords = (buf: Buffer): Fingerprint => ({ words: new Uint32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) });
const toBlob = (fp: Fingerprint) => Buffer.from(fp.words.buffer, fp.words.byteOffset, fp.words.byteLength);

/**
 * Finds intros and credits in the background, one season at a time. It only reads audio (a few
 * minutes at the start and end of each episode), never while a scan runs or while people watch on a busy machine,
 * and remembers the result so an episode is analysed once — again only when its file changes, the
 * algorithm improves, or a low-confidence result can be improved by newly added episodes. Manual
 * corrections are never overwritten here (only a correction made on vidalune.com goes before them).
 */
export class SegmentDetector {
  private queue: SeasonJob[] = [];
  private movieQueue: number[] = [];
  private running: DetectorStatus['running'] = null;
  private runningMovie: DetectorStatus['runningMovie'] = null;
  private waitingFor: DetectorStatus['waitingFor'] = null;
  private pumping = false;
  private stopped = false;
  private idleWaiters: Array<() => void> = [];
  private wake: (() => void) | null = null;
  /** Episodes of short seasons looked at again after a neighbouring season was analysed. */
  private revisited = new Set<number>();

  constructor(
    private readonly db: DB,
    private readonly readAudio: AudioReader,
    private readonly hooks: DetectorHooks,
    private readonly readers: { frames?: FrameReader; chapters?: ChapterReader } = {},
  ) {}

  /** Every episode file of a TV library, with the file playback picks first (highest resolution). */
  private episodeFiles(where?: { showId?: number; seasonNumber?: number; episodeIds?: number[] }): EpisodeFile[] {
    const conds = [eq(libraries.type, 'shows')];
    if (where?.showId !== undefined) conds.push(eq(episodes.showId, where.showId));
    if (where?.seasonNumber !== undefined) conds.push(eq(episodes.seasonNumber, where.seasonNumber));
    if (where?.episodeIds) conds.push(inArray(episodes.id, where.episodeIds.length ? where.episodeIds : [-1]));
    const rows = this.db
      .select({
        episodeId: episodes.id,
        showId: episodes.showId,
        seasonNumber: episodes.seasonNumber,
        episodeNumber: episodes.episodeNumber,
        fileId: mediaFiles.id,
        path: mediaFiles.path,
        size: mediaFiles.size,
        duration: mediaFiles.durationSec,
      })
      .from(episodes)
      .innerJoin(mediaFiles, eq(mediaFiles.episodeId, episodes.id))
      .innerJoin(shows, eq(shows.id, episodes.showId))
      .innerJoin(libraries, eq(libraries.id, shows.libraryId))
      .where(and(...conds))
      .orderBy(episodes.showId, episodes.seasonNumber, episodes.episodeNumber, desc(mediaFiles.height), mediaFiles.id)
      .all();
    const seen = new Set<number>();
    const out: EpisodeFile[] = [];
    for (const r of rows) {
      if (seen.has(r.episodeId)) continue;
      seen.add(r.episodeId);
      if (r.duration && r.duration > 60) out.push({ ...r, duration: r.duration });
    }
    return out;
  }

  /** Episodes that can be analysed (a file of more than a minute), optionally of one show. */
  eligible(showId?: number): Set<number> {
    return new Set(this.episodeFiles(showId === undefined ? undefined : { showId }).map((f) => f.episodeId));
  }

  /**
   * Episodes that need (another) analysis: never analysed, a different file or an older algorithm.
   * Weak results are redone when their season gets such new material (more to compare with).
   */
  private pending(files: EpisodeFile[]): EpisodeFile[] {
    if (!files.length) return [];
    const rows = new Map(
      this.db
        .select()
        .from(episodeSegments)
        .where(inArray(episodeSegments.episodeId, files.map((f) => f.episodeId)))
        .all()
        .map((r) => [r.episodeId, r]),
    );
    const season = (f: EpisodeFile) => `${f.showId}:${f.seasonNumber}`;
    const fresh = new Set<number>();
    const newMaterial = new Set<string>();
    for (const f of files) {
      const row = rows.get(f.episodeId);
      if (row?.manual) continue;
      if (!row || row.mediaFileId !== f.fileId || row.fileSize !== f.size || row.version < DETECTION_VERSION) {
        fresh.add(f.episodeId);
        newMaterial.add(season(f));
      }
    }
    return files.filter((f) => {
      if (fresh.has(f.episodeId)) return true;
      const row = rows.get(f.episodeId);
      if (!row || row.manual || row.status === 'error' || !newMaterial.has(season(f))) return false;
      return row.introConfidence !== 'high' || row.creditsConfidence !== 'high';
    });
  }

  /** Queues every season with episodes that still need analysis (after scans and at start-up). */
  enqueuePending(): number {
    if (!this.hooks.enabled()) return 0;
    const seasons = new Set<string>();
    for (const f of this.pending(this.episodeFiles())) {
      const key = `${f.showId}:${f.seasonNumber}`;
      if (seasons.has(key)) continue;
      seasons.add(key);
      this.add({ showId: f.showId, seasonNumber: f.seasonNumber, force: new Set() });
    }
    for (const m of this.pendingMovies(this.movieFiles())) this.addMovie(m.movieId);
    return seasons.size;
  }

  /** Every movie file of a movie library long enough to have credits, with the file playback picks first. */
  private movieFiles(movieIds?: number[]): MovieFile[] {
    const conds = [eq(libraries.type, 'movies')];
    if (movieIds) conds.push(inArray(movies.id, movieIds.length ? movieIds : [-1]));
    const rows = this.db
      .select({ movieId: movies.id, fileId: mediaFiles.id, path: mediaFiles.path, size: mediaFiles.size, duration: mediaFiles.durationSec })
      .from(movies)
      .innerJoin(mediaFiles, eq(mediaFiles.movieId, movies.id))
      .innerJoin(libraries, eq(libraries.id, movies.libraryId))
      .where(and(...conds))
      .orderBy(movies.id, desc(mediaFiles.height), mediaFiles.id)
      .all();
    const seen = new Set<number>();
    const out: MovieFile[] = [];
    for (const r of rows) {
      if (seen.has(r.movieId)) continue;
      seen.add(r.movieId);
      if (r.duration && r.duration >= MOVIE_MIN_SEC) out.push({ ...r, duration: r.duration });
    }
    return out;
  }

  /** Movies never looked at, with a different file since, or looked at by an older version. */
  private pendingMovies(files: MovieFile[]): MovieFile[] {
    if (!files.length) return [];
    const rows = new Map(this.db.select().from(movieSegments).where(inArray(movieSegments.movieId, files.map((f) => f.movieId))).all().map((r) => [r.movieId, r]));
    return files.filter((f) => {
      const row = rows.get(f.movieId);
      // Credits set by hand stay, also for another file (as with episodes); removing them analyses again.
      if (row?.manual) return false;
      return !row || row.mediaFileId !== f.fileId || row.fileSize !== f.size || row.version < MOVIE_DETECTION_VERSION;
    });
  }

  private addMovie(movieId: number): void {
    if (this.stopped || this.movieQueue.includes(movieId)) return;
    this.movieQueue.push(movieId);
    void this.pump();
  }

  /** Chapters first; without them the picture of the closing part (when picture analysis is on). */
  private async runMovie(movieId: number): Promise<void> {
    const f = this.movieFiles([movieId])[0];
    if (!f) return;
    if (!(await this.gate())) return;
    const title = this.db.select({ title: movies.title }).from(movies).where(eq(movies.id, movieId)).get()?.title ?? `Movie ${movieId}`;
    this.runningMovie = { movieId, title };
    try {
      const chapters = this.readers.chapters ? chapterSegments(await this.readers.chapters(f.path).catch(() => []), f.duration) : null;
      const visual = chapters?.credits ? null : await this.readVisualCredits(f, movieTailWindow(f.duration).start, true);
      if (this.stopped) return;
      const found = movieCredits(chapters, visual, f.duration);
      const values = {
        movieId,
        mediaFileId: f.fileId,
        fileSize: f.size,
        creditsStart: found?.start ?? null,
        creditsEnd: found?.end ?? null,
        creditsConfidence: found?.confidence ?? null,
        creditsSource: found?.source ?? null,
        postCreditsStart: found?.postCredits?.start ?? null,
        postCreditsEnd: found?.postCredits?.end ?? null,
        status: 'analyzed' as const,
        error: null,
        version: MOVIE_DETECTION_VERSION,
        detectedAt: Date.now(),
      };
      // Credits set by hand while this ran are kept.
      this.db.insert(movieSegments).values(values).onConflictDoUpdate({ target: movieSegments.movieId, set: values, setWhere: eq(movieSegments.manual, false) }).run();
      log.info(found ? `${title}: credits from ${Math.round(found.start)} s (${found.source})` : `${title}: no credits found`);
    } catch (err) {
      const values = { movieId, mediaFileId: f.fileId, fileSize: f.size, status: 'error' as const, error: ((err as Error).message || 'Could not analyse').slice(0, 500), version: MOVIE_DETECTION_VERSION, detectedAt: Date.now() };
      this.db.insert(movieSegments).values(values).onConflictDoUpdate({ target: movieSegments.movieId, set: values, setWhere: eq(movieSegments.manual, false) }).run();
    } finally {
      this.runningMovie = null;
    }
  }

  /**
   * Analyses again on request (manual corrections stay). Returns how many episodes were queued.
   */
  reanalyze(scope: { episodeId: number } | { showId: number; seasonNumber?: number } | { movieId: number } | 'all'): number {
    if (scope !== 'all' && 'movieId' in scope) {
      if (!this.movieFiles([scope.movieId]).length) return 0;
      this.addMovie(scope.movieId);
      return 1;
    }
    let movieCount = 0;
    if (scope === 'all') {
      const manual = new Set(this.db.select({ id: movieSegments.movieId }).from(movieSegments).where(eq(movieSegments.manual, true)).all().map((r) => r.id));
      for (const m of this.movieFiles()) {
        if (manual.has(m.movieId)) continue;
        this.addMovie(m.movieId);
        movieCount++;
      }
    }
    const files =
      scope === 'all'
        ? this.episodeFiles()
        : 'episodeId' in scope
          ? this.episodeFiles({ episodeIds: [scope.episodeId] })
          : this.episodeFiles({ showId: scope.showId, seasonNumber: scope.seasonNumber });
    const manual = new Set(
      files.length
        ? this.db
            .select({ id: episodeSegments.episodeId })
            .from(episodeSegments)
            .where(and(inArray(episodeSegments.episodeId, files.map((f) => f.episodeId)), eq(episodeSegments.manual, true)))
            .all()
            .map((r) => r.id)
        : [],
    );
    let count = 0;
    const bySeason = new Map<string, SeasonJob>();
    for (const f of files) {
      if (manual.has(f.episodeId)) continue;
      const key = `${f.showId}:${f.seasonNumber}`;
      if (!bySeason.has(key)) bySeason.set(key, { showId: f.showId, seasonNumber: f.seasonNumber, force: new Set() });
      bySeason.get(key)!.force.add(f.episodeId);
      count++;
    }
    // Stored references of these seasons are rebuilt from the new results.
    for (const job of bySeason.values()) {
      if (scope === 'all' || !('episodeId' in scope)) {
        this.db.delete(segmentReferences).where(and(eq(segmentReferences.showId, job.showId), eq(segmentReferences.seasonNumber, job.seasonNumber))).run();
      }
      this.add(job);
    }
    return count + movieCount;
  }

  private add(job: SeasonJob): void {
    if (this.stopped) return;
    const same = this.queue.find((j) => j.showId === job.showId && j.seasonNumber === job.seasonNumber);
    if (same) job.force.forEach((id) => same.force.add(id));
    else this.queue.push(job);
    void this.pump();
  }

  status(): DetectorStatus {
    const enabled = this.hooks.enabled();
    const files = this.episodeFiles();
    const rows = files.length ? this.db.select().from(episodeSegments).all() : [];
    const have = new Set(files.map((f) => f.episodeId));
    const current = rows.filter((r) => have.has(r.episodeId));
    const usable = (c: string | null, manual: boolean) => manual || c === 'high' || c === 'medium';
    const movieFiles = this.movieFiles();
    const movieIds = new Set(movieFiles.map((m) => m.movieId));
    const movieRows = movieFiles.length ? this.db.select().from(movieSegments).all().filter((r) => movieIds.has(r.movieId)) : [];
    return {
      enabled,
      state: !enabled ? 'disabled' : this.waitingFor ? 'waiting' : this.running || this.runningMovie ? 'running' : 'idle',
      waitingFor: this.waitingFor,
      running: this.running ? { ...this.running } : null,
      runningMovie: this.runningMovie ? { ...this.runningMovie } : null,
      queuedSeasons: this.queue.length,
      queuedMovies: this.movieQueue.length,
      movies: {
        total: movieFiles.length,
        analyzed: movieRows.filter((r) => r.status === 'analyzed').length,
        credits: movieRows.filter((r) => r.creditsStart !== null).length,
        pending: this.pendingMovies(movieFiles).length,
        errors: movieRows.filter((r) => r.status === 'error').length,
        manual: movieRows.filter((r) => r.manual).length,
      },
      counts: {
        episodes: files.length,
        analyzed: current.filter((r) => r.status === 'analyzed').length,
        recaps: current.filter((r) => r.recapStart !== null && usable(r.recapConfidence, r.manual)).length,
        intros: current.filter((r) => r.introStart !== null && usable(r.introConfidence, r.manual)).length,
        credits: current.filter((r) => r.creditsStart !== null && usable(r.creditsConfidence, r.manual)).length,
        pending: this.pending(files).length,
        errors: current.filter((r) => r.status === 'error').length,
        manual: current.filter((r) => r.manual).length,
        lowConfidence: current.filter((r) => !r.manual && (r.introConfidence === 'low' || r.creditsConfidence === 'low')).length,
        fromShared: current.filter((r) => r.recapSource === 'shared' || r.introSource === 'shared' || r.creditsSource === 'shared').length,
        central: current.filter((r) => r.recapSource === 'central' || r.introSource === 'central' || r.creditsSource === 'central').length,
        confirmed: current.filter((r) => r.shareState === 'shared' || r.shareState === 'verified').length,
      },
      version: DETECTION_VERSION,
    };
  }

  /** Resolves when nothing is queued or running (tests). */
  whenIdle(): Promise<void> {
    if (!this.pumping && !this.queue.length && !this.movieQueue.length) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Checks right away whether a waiting job can continue (playback or a scan just ended). */
  poke(): void {
    this.wake?.();
  }

  stop(): void {
    this.stopped = true;
    this.queue = [];
    this.movieQueue = [];
    this.wake?.();
  }

  /** Waits while detection is off, someone watches or a scan runs. False when stopped. */
  private async gate(): Promise<boolean> {
    for (;;) {
      if (this.stopped) return false;
      const busy = this.hooks.enabled() ? this.hooks.busy() : null;
      if (this.hooks.enabled() && !busy) {
        this.waitingFor = null;
        return true;
      }
      this.waitingFor = busy;
      await new Promise<void>((resolve) => {
        const t = setTimeout(done, this.hooks.retryMs ?? 30_000);
        t.unref?.();
        function done() {
          clearTimeout(t);
          resolve();
        }
        this.wake = done;
      });
      this.wake = null;
    }
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while ((this.queue.length || this.movieQueue.length) && !this.stopped) {
        // Seasons first (skipping intros is used most); movies after.
        if (!this.queue.length) {
          const movieId = this.movieQueue.shift()!;
          try {
            await this.runMovie(movieId);
          } catch (err) {
            log.error(`Credits detection failed for movie ${movieId}`, err);
          }
          continue;
        }
        const job = this.queue.shift()!;
        try {
          await this.runSeason(job);
        } catch (err) {
          log.error(`Intro/credits detection failed for show ${job.showId} season ${job.seasonNumber}`, err);
        }
      }
    } finally {
      this.pumping = false;
      this.running = null;
      this.runningMovie = null;
      this.waitingFor = null;
      this.idleWaiters.splice(0).forEach((w) => w());
    }
  }

  private async runSeason(job: SeasonJob): Promise<void> {
    const files = this.episodeFiles({ showId: job.showId, seasonNumber: job.seasonNumber });
    const pendingIds = new Set(this.pending(files).map((f) => f.episodeId));
    job.force.forEach((id) => {
      if (files.some((f) => f.episodeId === id)) pendingIds.add(id);
    });
    // Manual corrections always win, also over a forced run.
    for (const r of files.length ? this.db.select({ id: episodeSegments.episodeId, manual: episodeSegments.manual }).from(episodeSegments).where(inArray(episodeSegments.episodeId, [...pendingIds].length ? [...pendingIds] : [-1])).all() : []) {
      if (r.manual) pendingIds.delete(r.id);
    }
    if (!pendingIds.size) return;
    const title = this.db.select({ title: shows.title }).from(shows).where(eq(shows.id, job.showId)).get()?.title ?? `Show ${job.showId}`;

    // Only the episodes to analyse and their nearest neighbours need to be read, plus the earlier
    // episodes a recap may quote (read whole).
    const indexOf = new Map(files.map((f, i) => [f.episodeId, i]));
    const needed = new Set<number>();
    const wholeIds = new Set<number>();
    for (const id of pendingIds) {
      const i = indexOf.get(id)!;
      for (let d = -2; d <= 2; d++) if (files[i + d]) needed.add(i + d);
      for (let k = i - 1; k >= 0 && k >= i - RECAP_SOURCES; k--) {
        needed.add(k);
        wholeIds.add(files[k].episodeId);
      }
    }
    // Neighbours further away stand in when a close one is unreadable.
    const order = [...needed].sort((a, b) => a - b);
    // The first episodes of a season may open with the previous season's finale.
    const earlyPending = [...pendingIds].some((id) => indexOf.get(id)! < RECAP_SOURCES);
    const previousFiles = earlyPending ? this.previousSeasonEnd(job.showId, job.seasonNumber) : [];
    this.running = { showId: job.showId, showTitle: title, seasonNumber: job.seasonNumber, done: 0, total: order.length + previousFiles.length };
    log.info(`Looking for intros and credits: ${title} season ${job.seasonNumber} (${pendingIds.size} episode${pendingIds.size === 1 ? '' : 's'})`);

    const audio: EpisodeAudio[] = [];
    const failed = new Map<number, string>();
    for (const i of order) {
      if (!(await this.gate())) return;
      const f = files[i];
      try {
        audio.push(await this.readEpisode(f, wholeIds.has(f.episodeId)));
      } catch (err) {
        failed.set(f.episodeId, ((err as Error).message || 'Could not read the audio').slice(0, 500));
      }
      this.running.done++;
    }
    const previous: EpisodeAudio[] = [];
    for (const f of previousFiles) {
      if (!(await this.gate())) return;
      // Read whole once; kept afterwards (the last episodes of a season keep theirs).
      const a = await this.readEpisode(f, true).catch(() => null);
      if (a?.full) previous.push(a);
      this.running.done++;
    }
    if (this.stopped) return;

    // Other servers' fingerprints of this season's intro and credits count as references too.
    const shared = (await this.hooks.shared?.profile(job.showId, job.seasonNumber).catch(() => null)) ?? null;
    const local = this.references(job.showId, job.seasonNumber);
    const extra = sharedReferences(shared);
    const refs = { intro: [...local.intro, ...extra.intro], credits: [...local.credits, ...extra.credits] };
    const known = new Map(
      this.db
        .select()
        .from(episodeSegments)
        .where(inArray(episodeSegments.episodeId, [...files, ...previousFiles].map((f) => f.episodeId)))
        .all()
        .map((r) => [
          r.episodeId,
          {
            intro: r.introStart !== null && r.introEnd !== null ? { start: r.introStart, end: r.introEnd, confidence: r.introConfidence ?? 'low', source: 'audio' as const } : null,
            credits: r.creditsStart !== null && r.creditsEnd !== null ? { start: r.creditsStart, end: r.creditsEnd, confidence: r.creditsConfidence ?? 'low', source: 'audio' as const } : null,
            recap: r.recapStart !== null && r.recapEnd !== null ? { start: r.recapStart, end: r.recapEnd, confidence: r.recapConfidence ?? 'low', source: 'audio' as const } : null,
          },
        ]),
    );
    // A season with few episodes of its own is compared with the neighbouring seasons too.
    const outside = files.length <= OUTSIDE_WHEN_FEWER ? this.neighbours(job.showId, job.seasonNumber) : [];
    const results = await (this.hooks.runSeason ?? inlineSeasonRunner)(audio, refs, pendingIds, known, outside, previous);
    if (this.stopped) return;
    await this.widenCredits(files, audio, refs, pendingIds, results);
    if (this.stopped) return;
    await this.introsByPicture(files, pendingIds, results);
    if (this.stopped) return;
    await this.refineIntros(files, pendingIds, results, known);
    if (this.stopped) return;
    await this.refineRecaps(files, pendingIds, results);
    if (this.stopped) return;
    const byId = new Map(files.map((f) => [f.episodeId, f]));
    const now = Date.now();
    for (const id of pendingIds) {
      const f = byId.get(id)!;
      const error = failed.get(id);
      let d = results.get(id);
      // What was not found here (or not surely) comes from what other servers agree on, when they
      // looked at the same cut of the episode — also for a file whose audio could not be read.
      if (shared) {
        const theirs = sharedFor(shared, f.episodeNumber, f.duration);
        // Corrections made in the Control Center go before anything found, here or elsewhere.
        const forced = overridesFor(shared, f.episodeNumber, f.duration);
        const base: Detection = d ?? { recap: null, intro: null, credits: null, postCredits: null, introFrames: null, creditsFrames: null };
        let used = false;
        for (const kind of ['recap', 'intro', 'credits'] as const) {
          const o = forced[kind];
          if (o) {
            base[kind] = { start: o.start, end: o.end, confidence: 'high', source: 'central' };
            used = true;
            continue;
          }
          const t = theirs[kind];
          const mine = base[kind];
          if (!t || (mine && mine.confidence !== 'low')) continue;
          base[kind] = { start: t.start, end: t.end, confidence: t.confidence, source: 'shared' };
          used = true;
        }
        if (used) d = base;
      }
      if (!d || (error && !d.recap && !d.intro && !d.credits)) this.store(f, null, error ?? 'Not analysed', now);
      else this.store(f, d, null, now);
    }
    this.learnReferences(job, audio, results);
    // Shared detection: report what was found here (in the background; never holds detection up).
    void this.hooks.shared?.report(job.showId, job.seasonNumber).catch(() => undefined);
    // The whole-episode fingerprints are kept only for the season's last episodes: a successor may
    // come later, and the next season's first episodes may quote them.
    const keep = files.slice(-PREVIOUS_SEASON_SOURCES).map((f) => f.episodeId);
    this.db
      .update(segmentFingerprints)
      .set({ full: null })
      .where(and(inArray(segmentFingerprints.episodeId, files.map((f) => f.episodeId)), sql`${segmentFingerprints.episodeId} NOT IN (${sql.join(keep.length ? keep : [-1], sql`, `)})`))
      .run();
    this.revisitNeighbours(job);
    const found = [...results.values()];
    log.info(`${title} season ${job.seasonNumber}: ${found.filter((d) => d.recap && d.recap.confidence !== 'low').length} recap(s), ${found.filter((d) => d.intro && d.intro.confidence !== 'low').length} intro(s), ${found.filter((d) => d.credits && d.credits.confidence !== 'low').length} credits found`);
  }

  /** Seasons of a show that have episode files, in order (specials, season 0, stand apart). */
  private seasonsOf(showId: number): number[] {
    return [...new Set(this.episodeFiles({ showId }).map((f) => f.seasonNumber))].filter((n) => n > 0).sort((a, b) => a - b);
  }

  /** The last episodes of the season before this one, the last one first. */
  private previousSeasonEnd(showId: number, seasonNumber: number): EpisodeFile[] {
    if (seasonNumber <= 0) return [];
    const before = this.seasonsOf(showId).filter((n) => n < seasonNumber).pop();
    if (before === undefined) return [];
    return this.episodeFiles({ showId, seasonNumber: before }).slice(-PREVIOUS_SEASON_SOURCES).reverse();
  }

  /**
   * The closest episodes of the previous and the next season, from their stored fingerprints (they
   * are not read again here): the last ones of the season before, the first ones of the one after.
   */
  private neighbours(showId: number, seasonNumber: number): EpisodeAudio[] {
    if (seasonNumber <= 0) return [];
    const seasons = this.seasonsOf(showId);
    const before = seasons.filter((n) => n < seasonNumber).pop();
    const after = seasons.find((n) => n > seasonNumber);
    const prev = before === undefined ? [] : this.episodeFiles({ showId, seasonNumber: before }).slice(-OUTSIDE_WHEN_FEWER).reverse();
    const next = after === undefined ? [] : this.episodeFiles({ showId, seasonNumber: after }).slice(0, OUTSIDE_WHEN_FEWER);
    const order: EpisodeFile[] = [];
    for (let i = 0; i < OUTSIDE_WHEN_FEWER; i++) {
      if (prev[i]) order.push(prev[i]);
      if (next[i]) order.push(next[i]);
    }
    if (!order.length) return [];
    const rows = new Map(this.db.select().from(segmentFingerprints).where(inArray(segmentFingerprints.episodeId, order.map((f) => f.episodeId))).all().map((r) => [r.episodeId, r]));
    const out: EpisodeAudio[] = [];
    for (const f of order) {
      const r = rows.get(f.episodeId);
      if (!r || r.mediaFileId !== f.fileId || r.fileSize !== f.size || r.version !== FINGERPRINT_VERSION) continue;
      out.push({ id: f.episodeId, duration: f.duration, head: toWords(r.head), tail: toWords(r.tail), tailStart: r.tailStart });
    }
    return out;
  }

  /**
   * After a season is analysed, a short neighbouring season with weak results gets another look:
   * it can now be compared with this one.
   */
  private revisitNeighbours(job: SeasonJob): void {
    const seasons = this.seasonsOf(job.showId);
    const at = seasons.indexOf(job.seasonNumber);
    for (const n of [seasons[at - 1], seasons[at + 1]]) {
      if (n === undefined || at < 0) continue;
      const files = this.episodeFiles({ showId: job.showId, seasonNumber: n });
      if (!files.length || files.length > OUTSIDE_WHEN_FEWER) continue;
      const weak = this.db
        .select()
        .from(episodeSegments)
        .where(inArray(episodeSegments.episodeId, files.map((f) => f.episodeId)))
        .all()
        .filter((r) => !r.manual && r.version === DETECTION_VERSION && r.status === 'analyzed' && (r.introConfidence !== 'high' || r.creditsConfidence !== 'high') && !this.revisited.has(r.episodeId));
      if (!weak.length) continue;
      // Once per episode per run of the server, so two short seasons do not keep waking each other.
      weak.forEach((r) => this.revisited.add(r.episodeId));
      this.add({ showId: job.showId, seasonNumber: n, force: new Set(weak.map((r) => r.episodeId)) });
    }
  }

  /**
   * Credits that already play when the closing part starts are longer than that part: those episodes
   * (and their neighbours, to compare with) are read from further back and compared again.
   */
  private async widenCredits(files: EpisodeFile[], audio: EpisodeAudio[], refs: References, pendingIds: Set<number>, results: Map<number, Detection>): Promise<void> {
    const cut = new Set(audio.filter((a) => pendingIds.has(a.id) && results.get(a.id)?.creditsFrames && results.get(a.id)!.creditsFrames![0] * FRAME_SEC <= AT_TAIL_START_SEC).map((a) => a.id));
    if (!cut.size) return;
    let widened = false;
    const byId = new Map(files.map((f) => [f.episodeId, f]));
    for (let i = 0; i < audio.length; i++) {
      const a = audio[i];
      if (!cut.has(a.id) && !cut.has(audio[i - 1]?.id) && !cut.has(audio[i + 1]?.id)) continue;
      const start = wideTailStart(a.duration);
      if (a.tailStart <= start) continue;
      if (!(await this.gate())) return;
      try {
        const pcm = await this.readAudio(byId.get(a.id)!.path, start, a.duration - start);
        const [tail] = await (this.hooks.fingerprint ?? inlineFingerprintRunner)([pcm]);
        // A read that stopped short would leave out the credits themselves.
        if (!tail || tail.words.length <= a.tail.words.length) continue;
        a.tail = tail;
        a.tailStart = start;
        widened = true;
        this.db.update(segmentFingerprints).set({ tail: toBlob(tail), tailStart: start }).where(eq(segmentFingerprints.episodeId, a.id)).run();
      } catch (err) {
        log.debug(`Could not read more of ${byId.get(a.id)?.path}: ${(err as Error).message}`);
      }
      await this.rest();
    }
    if (this.stopped || !widened) return;
    const again = await (this.hooks.runSeason ?? inlineSeasonRunner)(audio.map((a) => ({ ...a, full: null })), { intro: [], credits: refs.credits }, new Set(audio.filter((a) => pendingIds.has(a.id)).map((a) => a.id)), new Map(), [], []);
    for (const [id, d] of again) {
      const old = results.get(id);
      if (old) results.set(id, { ...old, credits: d.credits, postCredits: d.postCredits, creditsFrames: d.creditsFrames });
    }
  }

  /**
   * Episodes without an intro in their audio (a theme that differs every time) are looked at: the
   * same series of shots in the openings of the nearest episodes is the intro. Keyframes only, so
   * this costs little; the edges are placed precisely afterwards.
   */
  private async introsByPicture(files: EpisodeFile[], pendingIds: Set<number>, results: Map<number, Detection>): Promise<void> {
    if (!this.readers.frames || !(this.hooks.video?.() ?? true) || files.length < 2) return;
    const openings = new Map<number, FrameStats[] | null>();
    const opening = async (f: EpisodeFile) => {
      if (!openings.has(f.episodeId)) {
        if (!(await this.gate())) return null;
        openings.set(f.episodeId, await this.readers.frames!(f.path, 0, Math.min(PICTURE_OPENING_SEC, headWindow(f.duration).end), 'keyframes').catch(() => null));
        await this.rest();
      }
      return openings.get(f.episodeId) ?? null;
    };
    for (let i = 0; i < files.length; i++) {
      const d = results.get(files[i].episodeId);
      if (!pendingIds.has(files[i].episodeId) || !d || (d.intro && d.intro.confidence !== 'low')) continue;
      const own = await opening(files[i]);
      if (!own) continue;
      const near = files.map((p, j) => ({ p, dist: Math.abs(i - j) })).filter((x) => x.dist > 0).sort((a, b) => a.dist - b.dist).slice(0, PICTURE_PEERS);
      const peers: FrameStats[][] = [];
      for (const { p } of near) {
        const frames = await opening(p);
        if (frames) peers.push(frames);
      }
      if (this.stopped) return;
      const found = pictureIntro(own, peers);
      if (found) results.set(files[i].episodeId, { ...d, intro: { ...found, confidence: 'medium', source: 'video' }, introFrames: null });
    }
  }

  /**
   * Places the intro's start and end by the picture: the intro looks the same in every episode, the
   * scenes around it do not (the audio alone can be off when the music starts under the last line of
   * a scene or fades before the last title shot). Compared with the nearest episodes that have an
   * intro; the middle of what they say is taken. Without video analysis, or when the picture does not
   * settle it, the edge from the audio stays.
   */
  private async refineIntros(files: EpisodeFile[], pendingIds: Set<number>, results: Map<number, Detection>, known: Map<number, Pick<Detection, 'intro'>>): Promise<void> {
    if (!this.readers.frames || !(this.hooks.video?.() ?? true)) return;
    // The edges the audio gave, before any are moved (episodes are lined up by them).
    const edges = new Map<number, { start: number; end: number }>();
    for (const f of files) {
      const d = results.get(f.episodeId);
      const intro = d ? d.intro : known.get(f.episodeId)?.intro;
      if (intro && intro.confidence !== 'low' && intro.source !== 'chapters' && intro.source !== 'shared' && intro.source !== 'central') edges.set(f.episodeId, { start: intro.start, end: intro.end });
    }
    const frames = new Map<string, FrameStats[] | null>();
    const around = async (f: EpisodeFile, t: number) => {
      const key = `${f.episodeId}:${t}`;
      if (!frames.has(key)) {
        if (!(await this.gate())) return null;
        frames.set(key, await this.readers.frames!(f.path, Math.max(0, t - EDGE_WINDOW_SEC), EDGE_WINDOW_SEC * 2, 'dense').catch(() => null));
      }
      return frames.get(key) ?? null;
    };
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const d = results.get(f.episodeId);
      const own = edges.get(f.episodeId);
      if (!pendingIds.has(f.episodeId) || !d?.intro || (d.intro.source !== 'audio' && d.intro.source !== 'video') || !own) continue;
      const peers = files
        .map((p, j) => ({ p, dist: Math.abs(i - j) }))
        .filter((x) => x.dist > 0 && edges.has(x.p.episodeId))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, EDGE_PEERS)
        .map((x) => x.p);
      if (!peers.length) continue;
      const moved = { start: own.start, end: own.end };
      for (const side of ['start', 'end'] as const) {
        const mine = await around(f, own[side]);
        if (!mine) continue;
        const found: number[] = [];
        for (const p of peers) {
          const theirs = await around(p, edges.get(p.episodeId)![side]);
          const at = theirs ? pictureEdge(mine, own[side], theirs, edges.get(p.episodeId)![side], side) : null;
          if (at !== null) found.push(at);
        }
        if (found.length) moved[side] = Math.round(median(found) * 10) / 10;
      }
      if (this.stopped) return;
      if (moved.end - moved.start >= Math.min(10, (own.end - own.start) * 0.8)) d.intro = { ...d.intro, start: moved.start, end: moved.end };
    }
  }

  /**
   * Places a recap's edges by the picture: a recap is cut from other episodes, so it starts and ends
   * on a cut, and right before the intro when that follows. A title card or black before the first
   * clip ("Previously on…") belongs to it.
   */
  private async refineRecaps(files: EpisodeFile[], pendingIds: Set<number>, results: Map<number, Detection>): Promise<void> {
    if (!this.readers.frames || !(this.hooks.video?.() ?? true)) return;
    const read = async (f: EpisodeFile, start: number, length: number) => ((await this.gate()) ? await this.readers.frames!(f.path, Math.max(0, start), length, 'dense').catch(() => null) : null);
    for (const f of files) {
      const d = results.get(f.episodeId);
      const recap = d?.recap;
      if (!pendingIds.has(f.episodeId) || !recap || recap.source !== 'audio' || recap.confidence === 'low') continue;
      let { start, end } = recap;
      if (start > 0 && start <= TITLE_LEAD_IN_SEC) {
        const opening = await read(f, 0, start + 1);
        if (opening && isTitleLeadIn(opening, start)) start = 0;
      }
      if (start > 0) {
        const around = await read(f, start - EDGE_WINDOW_SEC, EDGE_WINDOW_SEC * 2);
        start = (around && cutNear(around, start, RECAP_EDGE_SEC)) ?? start;
      }
      const intro = d.intro && d.intro.confidence !== 'low' ? d.intro : null;
      if (intro && Math.abs(intro.start - end) <= RECAP_EDGE_SEC) end = intro.start;
      else {
        const around = await read(f, end - EDGE_WINDOW_SEC, EDGE_WINDOW_SEC * 2);
        end = (around && cutNear(around, end, RECAP_EDGE_SEC)) ?? end;
      }
      if (this.stopped) return;
      if (end - start >= 10) d.recap = { ...recap, start, end };
    }
  }

  /**
   * Analyses one season without storing anything and reports, per episode, what was found with
   * each neighbour and why results were rejected (for the `vidalune intros` command).
   */
  async diagnose(showId: number, seasonNumber: number): Promise<SeasonDiagnosis> {
    const files = this.episodeFiles({ showId, seasonNumber });
    const audio: EpisodeAudio[] = [];
    const errors = new Map<number, string>();
    for (const f of files) {
      try {
        audio.push(await this.readEpisode(f));
      } catch (err) {
        errors.set(f.episodeId, (err as Error).message);
      }
    }
    const tracks = new Map(
      files.length
        ? this.db
            .select({ id: mediaFiles.id, tracks: mediaFiles.audioTracks, codec: mediaFiles.audioCodec, channels: mediaFiles.audioChannels })
            .from(mediaFiles)
            .where(inArray(mediaFiles.id, files.map((f) => f.fileId)))
            .all()
            .map((r) => [r.id, r])
        : [],
    );
    return diagnoseSeason(
      files.map((f) => {
        const t = tracks.get(f.fileId);
        const first = t?.tracks?.[0];
        return { id: f.episodeId, episodeNumber: f.episodeNumber, path: f.path, audio: first ? `${first.codec ?? '?'} ${first.channels ?? '?'}ch ${first.language ?? ''}`.trim() : `${t?.codec ?? '?'} ${t?.channels ?? '?'}ch`, audioTracks: t?.tracks?.length ?? 0, error: errors.get(f.episodeId) ?? null };
      }),
      audio,
    );
  }

  /**
   * An episode's fingerprints and what else was found in its file: from the cache when this same
   * file was read before, otherwise read now (and cached, so an interrupted run continues here).
   * `whole`: also the whole episode (a later episode may quote it in its recap).
   */
  private async readEpisode(f: EpisodeFile, whole = false): Promise<EpisodeAudio> {
    const head = headWindow(f.duration);
    const tail = tailWindow(f.duration);
    const cached = this.db.select().from(segmentFingerprints).where(eq(segmentFingerprints.episodeId, f.episodeId)).get();
    if (cached && cached.mediaFileId === f.fileId && cached.fileSize === f.size && cached.version === FINGERPRINT_VERSION && (!whole || cached.full)) {
      let extras = cached.extras ? (JSON.parse(cached.extras) as { v?: number; chapters: ChapterSegments | null; visual: VisualCredits | null }) : { chapters: null, visual: null };
      if ((extras.v ?? 1) < EXTRAS_VERSION) {
        // The picture is looked at again (a better way to find credits); the audio stays.
        extras = await this.readExtras(f, tail.start);
        this.db.update(segmentFingerprints).set({ extras: JSON.stringify(extras) }).where(eq(segmentFingerprints.episodeId, f.episodeId)).run();
      }
      return { id: f.episodeId, duration: f.duration, head: toWords(cached.head), tail: toWords(cached.tail), tailStart: cached.tailStart, chapters: extras.chapters, visual: extras.visual, full: cached.full ? toWords(cached.full) : null };
    }
    let headPcm: Int16Array;
    let tailPcm: Int16Array;
    let full: Fingerprint | null = null;
    if (whole) {
      // One read of the whole audio gives the opening and closing parts too.
      const pcm = await this.readAudio(f.path, 0, f.duration);
      headPcm = pcm.subarray(0, Math.round(head.end * SAMPLE_RATE));
      tailPcm = pcm.subarray(Math.round(tail.start * SAMPLE_RATE), Math.round(tail.end * SAMPLE_RATE));
      [full] = await (this.hooks.fingerprint ?? inlineFingerprintRunner)([pcm]);
    } else {
      headPcm = await this.readAudio(f.path, head.start, head.end - head.start);
      await this.rest();
      if (!(await this.gate())) throw new Error('Stopped');
      tailPcm = await this.readAudio(f.path, tail.start, tail.end - tail.start);
    }
    await this.rest();
    if (headPcm.length < SAMPLE_RATE * 5 || tailPcm.length < SAMPLE_RATE * 5) throw new Error('The file has no readable audio');
    const { chapters, visual } = await this.readExtras(f, tail.start);
    const [headPrint, tailPrint] = await (this.hooks.fingerprint ?? inlineFingerprintRunner)([headPcm, tailPcm]);
    const out: EpisodeAudio = { id: f.episodeId, duration: f.duration, head: headPrint!, tail: tailPrint!, tailStart: tail.start, chapters, visual, full };
    const row = { episodeId: f.episodeId, mediaFileId: f.fileId, fileSize: f.size, version: FINGERPRINT_VERSION, head: toBlob(out.head), tail: toBlob(out.tail), tailStart: tail.start, full: full ? toBlob(full) : null, extras: JSON.stringify({ v: EXTRAS_VERSION, chapters, visual }), createdAt: Date.now() };
    this.db.insert(segmentFingerprints).values(row).onConflictDoUpdate({ target: segmentFingerprints.episodeId, set: row }).run();
    return out;
  }

  /** Chapters and credits in the picture: what the file shows besides its audio. */
  private async readExtras(f: EpisodeFile, tailStart: number) {
    const chapters = this.readers.chapters ? chapterSegments(await this.readers.chapters(f.path).catch(() => []), f.duration) : null;
    // Episodes too may open their credits with names over artwork before the plain cards roll.
    const visual = await this.readVisualCredits(f, tailStart, true);
    return { v: EXTRAS_VERSION, chapters, visual };
  }

  /** A short pause between reads while someone watches, so their stream always comes first. */
  private async rest(): Promise<void> {
    const ms = this.hooks.pace?.() ?? 0;
    if (ms > 0) await new Promise((r) => setTimeout(r, ms).unref?.());
  }

  /**
   * Credits in the picture: keyframes of the closing minutes first (cheap), then every half second
   * around the start that was found, to place it precisely. Problems with the video (an unusual
   * codec, no video track) only mean this source is not used. `leadIn`: a styled opening of the
   * credits before the plain cards counts too.
   */
  private async readVisualCredits(f: { path: string; duration: number }, from: number, leadIn = false) {
    if (!this.readers.frames || !(this.hooks.video?.() ?? true)) return null;
    try {
      if (!(await this.gate())) return null;
      let frames = await this.readers.frames(f.path, from, f.duration - from, 'keyframes');
      let found = findCredits(frames, f.duration);
      if (!found) return null;
      // Text from the first frame on: these are long credits that started before this part.
      const wide = wideTailStart(f.duration);
      if (found.start - from <= AT_PICTURE_START_SEC && wide < from && (await this.gate())) {
        frames = [...(await this.readers.frames(f.path, wide, from - wide, 'keyframes')).filter((x) => x.t < from), ...frames];
        found = findCredits(frames, f.duration) ?? found;
      }
      if (leadIn && found.kind === 'card') {
        const start = creditsLeadIn(frames, found.start);
        // The opening has text over the picture: refine its start like credits over the picture.
        if (start < found.start) found = { ...found, start, kind: 'overlay' };
      }
      if (!(await this.gate())) return found;
      const around = await this.readers.frames(f.path, Math.max(0, found.start - 20), 25, 'dense');
      return { ...found, start: refineStart(around, found.start, found.kind) };
    } catch (err) {
      log.debug(`Could not analyse the picture of ${f.path}: ${(err as Error).message}`);
      return null;
    }
  }

  private store(f: EpisodeFile, d: Detection | null, error: string | null, now: number): void {
    const values = {
      episodeId: f.episodeId,
      mediaFileId: f.fileId,
      fileSize: f.size,
      recapStart: d?.recap?.start ?? null,
      recapEnd: d?.recap?.end ?? null,
      recapConfidence: d?.recap?.confidence ?? null,
      recapSource: d?.recap?.source ?? null,
      introStart: d?.intro?.start ?? null,
      introEnd: d?.intro?.end ?? null,
      introConfidence: d?.intro?.confidence ?? null,
      creditsStart: d?.credits?.start ?? null,
      creditsEnd: d?.credits?.end ?? null,
      creditsConfidence: d?.credits?.confidence ?? null,
      introSource: d?.intro?.source ?? null,
      creditsSource: d?.credits?.source ?? null,
      postCreditsStart: d?.postCredits?.start ?? null,
      postCreditsEnd: d?.postCredits?.end ?? null,
      status: error ? ('error' as const) : ('analyzed' as const),
      error,
      method: 'automatic' as const,
      version: DETECTION_VERSION,
      manual: false,
      detectedAt: now,
    };
    // A manual correction saved while this job ran is kept.
    this.db.insert(episodeSegments).values(values).onConflictDoUpdate({ target: episodeSegments.episodeId, set: values, setWhere: eq(episodeSegments.manual, false) }).run();
  }

  private references(showId: number, seasonNumber: number) {
    const rows = this.db
      .select()
      .from(segmentReferences)
      .where(and(eq(segmentReferences.showId, showId), eq(segmentReferences.seasonNumber, seasonNumber), eq(segmentReferences.version, DETECTION_VERSION)))
      .all();
    return { intro: rows.filter((r) => r.kind === 'intro').map((r) => toWords(r.words)), credits: rows.filter((r) => r.kind === 'credits').map((r) => toWords(r.words)) };
  }

  /**
   * Keeps the fingerprint of a confidently found intro/credits (a few versions per season), so
   * an episode added later is matched without reading its neighbours again.
   */
  private learnReferences(job: SeasonJob, audio: EpisodeAudio[], results: Map<number, Detection>): void {
    const byId = new Map(audio.map((a) => [a.id, a]));
    for (const kind of ['intro', 'credits'] as const) {
      const existing = this.references(job.showId, job.seasonNumber)[kind];
      for (const [id, d] of results) {
        if (existing.length >= MAX_REFERENCES) break;
        const span = kind === 'intro' ? d.intro : d.credits;
        const frames = kind === 'intro' ? d.introFrames : d.creditsFrames;
        const a = byId.get(id);
        if (!span || span.confidence !== 'high' || span.source !== 'audio' || !frames || !a) continue;
        const words = (kind === 'intro' ? a.head : a.tail).words.slice(frames[0], frames[1]);
        const fp = { words };
        const minFrames = Math.round(words.length * 0.8);
        if (existing.some((r) => longestCommonSegment(fp, r, { minFrames: Math.min(minFrames, Math.round(r.words.length * 0.8)) }))) continue;
        existing.push(fp);
        this.db
          .insert(segmentReferences)
          .values({ showId: job.showId, seasonNumber: job.seasonNumber, kind, words: Buffer.from(words.buffer, words.byteOffset, words.byteLength), version: DETECTION_VERSION })
          .run();
      }
    }
  }
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
