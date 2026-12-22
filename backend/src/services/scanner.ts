import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, isNull, notExists, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { episodes, libraries, mediaFiles, movies, seasons, shows, subtitles, type FileSnapshot } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { awayFiles, confirmedFolders, isConfirmed } from './emptied-folders.js';
import type { MetadataService } from './metadata.js';
import { isFilesystemRoot } from './paths.js';
import {
  isExtraFile,
  isSubtitleFile,
  isVideoFile,
  normalizeTitle,
  parseEpisodePath,
  parseMoviePath,
  parseSubtitleName,
  sortTitle,
} from './parser.js';
import type { Prober, ProbeResult } from './probe.js';
import { ReplacementTracker, snapshot } from './replacements.js';
import { isOptimizedCopy, removeCopiesBeside } from './optimized-copy.js';
import type { MusicScanner } from './music-scanner.js';

const log = createLogger('scanner');

const SKIP_DIRS = new Set(['@eadir', '#recycle', '$recycle.bin', 'lost+found', '.trash', '.trashes', 'system volume information']);

export interface ScanProgress {
  phase: 'discovering' | 'analyzing' | 'cleaning' | 'metadata' | 'done';
  processed: number;
  total: number;
  /** Path (relative to the library) of the file being analysed. */
  currentFile?: string | null;
}

export interface ScanOptions {
  refreshMetadata?: boolean;
  /** Probe every file again, not only new and changed ones (e.g. after an FFprobe update). */
  full?: boolean;
  onProgress?: (p: ScanProgress) => void;
  /** Awaited between files; resolves when the scan may continue (used to pause scans). */
  checkpoint?: () => Promise<void>;
  /**
   * The administrator confirmed that an empty folder is really empty (a new or wiped drive): its
   * files are removed. Without it an empty folder keeps everything, as an unmounted drive looks the
   * same. Counts for the folders the last scan reported, not for one that emptied since.
   */
  confirmEmpty?: boolean;
}

export interface ScanSummary {
  found: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  failed: number;
  unparsed: number;
  metadataMatched: number;
  metadataUnmatched: number;
  durationMs: number;
  /** Files kept because the folder was empty (unmounted, or a new drive the administrator has to confirm). */
  keptEmpty: number;
  /** The empty folders those files belong to. */
  emptyFolders: string[];
}

interface DiscoveredFiles {
  videos: string[];
  subtitlesByDir: Map<string, string[]>;
  /** Folders that exist but could not be read (a NAS hiccup, a permission change): their files are not gone. */
  unreadable: string[];
}

/** A folder that is really gone, as opposed to one that could not be read just now. */
const isGone = (err: unknown) => ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException)?.code ?? '');

export async function discoverFiles(root: string): Promise<DiscoveredFiles> {
  const videos: string[] = [];
  const subtitlesByDir = new Map<string, string[]>();
  const visited = new Set<string>();
  const unreadable: string[] = [];

  async function walk(dir: string): Promise<void> {
    let real: string;
    try {
      real = await fsp.realpath(dir);
    } catch (err) {
      if (!isGone(err)) unreadable.push(dir);
      return;
    }
    if (visited.has(real)) return; // symlink loop protection
    visited.add(real);
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      log.warn(`Cannot read folder ${dir}`, err);
      if (!isGone(err)) unreadable.push(dir);
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const st = await fsp.stat(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch (err) {
          // A link to a share that does not answer: what is behind it is not gone.
          if (!isGone(err)) unreadable.push(full);
          continue;
        }
      }
      if (isDir) {
        if (!SKIP_DIRS.has(entry.name.toLowerCase())) await walk(full);
      } else if (isFile) {
        // The optimizer's copy next to a film is not a second file of it.
        if (isVideoFile(entry.name) && !isOptimizedCopy(entry.name)) videos.push(full);
        else if (isSubtitleFile(entry.name)) {
          const list = subtitlesByDir.get(dir) ?? [];
          list.push(entry.name);
          subtitlesByDir.set(dir, list);
        }
      }
    }
  }

  await walk(root);
  videos.sort();
  return { videos, subtitlesByDir, unreadable };
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

export class LibraryScanner {
  constructor(
    private readonly db: DB,
    private readonly probe: Prober,
    private readonly metadata: MetadataService,
    private readonly probeConcurrency = 1,
    private readonly replacements = new ReplacementTracker(db),
    private readonly music: MusicScanner | null = null,
  ) {}

  async scan(libraryId: number, opts: ScanOptions = {}): Promise<ScanSummary> {
    const started = Date.now();
    const lib = this.db.select().from(libraries).where(eq(libraries.id, libraryId)).get();
    if (!lib) throw new Error(`Library ${libraryId} not found`);
    if (isFilesystemRoot(lib.path)) throw new Error('A library cannot use a filesystem root path.');
    const report = (p: ScanProgress) => opts.onProgress?.(p);
    const summary: ScanSummary = { found: 0, added: 0, updated: 0, unchanged: 0, removed: 0, failed: 0, unparsed: 0, metadataMatched: 0, metadataUnmatched: 0, durationMs: 0, keptEmpty: 0, emptyFolders: [] };

    log.info(`Library scan started: ${lib.name} (${lib.path})${opts.full ? ' — re-analysing every file' : ''}`);
    report({ phase: 'discovering', processed: 0, total: 0 });

    let rootStat: fs.Stats;
    try {
      rootStat = await fsp.stat(lib.path);
    } catch {
      throw new Error(`Library folder ${lib.path} is not available. Is the volume mounted?`);
    }
    if (!rootStat.isDirectory()) throw new Error(`${lib.path} is not a folder`);

    if (lib.type === 'music') {
      if (!this.music) throw new Error('Music libraries are not available on this server.');
      await this.music.scan(lib, opts, summary);
      summary.durationMs = Date.now() - started;
      report({ phase: 'done', processed: summary.found, total: summary.found });
      log.info(`Library scan finished: ${lib.name} — ${summary.added} added, ${summary.updated} updated, ${summary.removed} removed, ${summary.failed} failed`);
      return summary;
    }

    const { videos, subtitlesByDir, unreadable } = await discoverFiles(lib.path);
    const candidates = videos.filter((v) => !isExtraFile(path.relative(lib.path, v)));
    summary.found = candidates.length;
    log.info(`Found ${candidates.length} media files in ${lib.name}`);

    const existing = new Map(this.db.select().from(mediaFiles).where(eq(mediaFiles.libraryId, libraryId)).all().map((f) => [f.path, f]));
    const seen = new Set<string>();
    const newMovieIds = new Set<number>();
    const newShowIds = new Set<number>();
    const newEpisodeIds = new Set<number>();
    const showSeasonsToRefresh = new Map<number, Set<number>>();
    // New files per movie/episode ("movie:12"), to recognise a swapped file within this scan.
    const addedFor = new Map<string, FileSnapshot>();
    const itemKey = (f: { movieId: number | null; episodeId: number | null }) => (f.movieId ? `movie:${f.movieId}` : f.episodeId ? `episode:${f.episodeId}` : null);

    report({ phase: 'analyzing', processed: 0, total: candidates.length });
    let processed = 0;

    await mapLimit(candidates, this.probeConcurrency, async (file) => {
      seen.add(file);
      await opts.checkpoint?.();
      report({ phase: 'analyzing', processed, total: candidates.length, currentFile: path.relative(lib.path, file) });
      try {
        const st = await fsp.stat(file);
        const prev = existing.get(file);
        const unchanged = !opts.full && prev && prev.size === st.size && Math.floor(prev.mtimeMs) === Math.floor(st.mtimeMs) && !prev.probeError;
        let fileId: number;
        if (unchanged && prev) {
          fileId = prev.id;
          summary.unchanged++;
        } else {
          let info: ProbeResult | null = null;
          let probeError: string | null = null;
          try {
            info = await this.probe(file);
          } catch (err) {
            probeError = (err as Error).message.slice(0, 500);
            log.warn(`FFprobe failed for ${file}`, err);
            summary.failed++;
          }
          const values = {
            libraryId,
            path: file,
            size: st.size,
            mtimeMs: Math.floor(st.mtimeMs),
            container: info?.container ?? (path.extname(file).slice(1).toLowerCase() || null),
            durationSec: info?.durationSec ?? null,
            bitrate: info?.bitrate ?? null,
            videoCodec: info?.videoCodec ?? null,
            videoProfile: info?.videoProfile ?? null,
            videoBitDepth: info?.videoBitDepth ?? null,
            videoRange: info?.videoRange ?? null,
            width: info?.width ?? null,
            height: info?.height ?? null,
            fps: info?.fps ?? null,
            audioCodec: info?.audioCodec ?? null,
            audioChannels: info?.audioChannels ?? null,
            audioTracks: info?.audioTracks ?? [],
            subtitleTracks: info?.subtitleTracks ?? [],
            probeError,
            updatedAt: Date.now(),
          };
          if (prev) {
            this.db.update(mediaFiles).set(values).where(eq(mediaFiles.id, prev.id)).run();
            fileId = prev.id;
            summary.updated++;
            // Same name, different content (a release replaced in place): remember what it was.
            if (!prev.probeError && prev.videoCodec && info && prev.size !== st.size) {
              const target = prev.movieId ? { movieId: prev.movieId } : prev.episodeId ? { episodeId: prev.episodeId } : null;
              if (target) this.replacements.record(target, snapshot(prev), snapshot({ ...values, path: file }));
            }
          } else {
            fileId = this.db.insert(mediaFiles).values(values).returning({ id: mediaFiles.id }).get().id;
            summary.added++;
          }
        }

        let current = prev && unchanged ? prev : this.db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId)).get()!;
        if (lib.type === 'movies') {
          if (!current.movieId) {
            const { id, created } = this.linkMovie(libraryId, lib.path, file);
            this.db.update(mediaFiles).set({ movieId: id }).where(eq(mediaFiles.id, fileId)).run();
            if (created) newMovieIds.add(id);
          }
        } else if (!current.episodeId) {
          const linked = this.linkEpisode(libraryId, lib.path, file);
          if (!linked) {
            summary.unparsed++;
            log.warn(`Could not detect season/episode for ${path.relative(lib.path, file)} — expected names like S01E02 or 1x02`);
          } else {
            this.db.update(mediaFiles).set({ episodeId: linked.episodeId }).where(eq(mediaFiles.id, fileId)).run();
            if (linked.episodeCreated) newEpisodeIds.add(linked.episodeId);
            if (linked.showCreated) newShowIds.add(linked.showId);
            else if (linked.episodeCreated) {
              const set = showSeasonsToRefresh.get(linked.showId) ?? new Set<number>();
              set.add(linked.season);
              showSeasonsToRefresh.set(linked.showId, set);
            }
          }
        }
        if (!prev) {
          current = this.db.select().from(mediaFiles).where(eq(mediaFiles.id, fileId)).get()!;
          const key = itemKey(current);
          if (key) addedFor.set(key, snapshot(current));
        }
        this.syncSubtitles(fileId, file, subtitlesByDir.get(path.dirname(file)) ?? []);
      } catch (err) {
        summary.failed++;
        log.error(`Failed to process ${file}`, err);
      }
      processed++;
      report({ phase: 'analyzing', processed, total: candidates.length, currentFile: null });
    });

    // ---- removals
    report({ phase: 'cleaning', processed: 0, total: 0 });
    // Files in a folder that could not be read this time are not missing: they stay until a scan sees them.
    const insideUnreadable = (file: string) => unreadable.some((dir) => file === dir || file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep));
    const notSeen = [...existing.values()].filter((f) => !seen.has(f.path));
    let missing = notSeen.filter((f) => !insideUnreadable(f.path));
    if (missing.length < notSeen.length) {
      log.warn(`Keeping ${notSeen.length - missing.length} files in ${lib.name}: ${unreadable.length} folder(s) could not be read (${unreadable.slice(0, 3).join(', ')})`);
    }
    const lastFiles = new Map<string, FileSnapshot>();
    const confirmed = confirmedFolders(lib, opts.confirmEmpty);
    if (candidates.length === 0 && existing.size > 0 && !isConfirmed(lib.path, confirmed)) {
      log.warn(`No media found in ${lib.path} but ${existing.size} files are known — skipping removal in case the drive is not mounted`);
      summary.keptEmpty = existing.size;
      summary.emptyFolders = [lib.path];
      missing = [];
    } else if (missing.length > 0) {
      // A folder below this one that is there but empty: a drive that fell away looks like that.
      const away = this.awayFiles(lib, missing, seen, confirmed);
      if (away.files.length) {
        log.warn(`Keeping ${away.files.length} files in ${lib.name}: their folder is empty, in case its drive is not mounted (${away.folders.slice(0, 3).join(', ')})`);
        summary.keptEmpty = away.files.length;
        summary.emptyFolders = away.folders;
        const kept = new Set(away.files.map((f) => f.id));
        missing = missing.filter((f) => !kept.has(f.id));
      }
    }
    if (missing.length > 0) {
      for (const f of missing) {
        const key = itemKey(f);
        if (!key) continue;
        const gone = snapshot(f);
        const replacement = addedFor.get(key);
        // The movie or episode got a new file in this same scan: an upgrade or re-release.
        if (replacement) this.replacements.record(f.movieId ? { movieId: f.movieId } : { episodeId: f.episodeId! }, gone, replacement);
        else lastFiles.set(key, gone);
      }
      const ids = missing.map((f) => f.id);
      removeCopiesBeside(this.db, ids);
      for (let i = 0; i < ids.length; i += 500) {
        this.db.delete(mediaFiles).where(inArray(mediaFiles.id, ids.slice(i, i + 500))).run();
      }
      summary.removed = missing.length;
      log.info(`Removed ${missing.length} missing files from ${lib.name}`);
    }
    this.cleanupOrphans(libraryId, lastFiles);

    // ---- metadata
    if (this.metadata.enabled) {
      const movieTargets = lib.type === 'movies'
        ? this.db
            .select({ id: movies.id })
            .from(movies)
            .where(opts.refreshMetadata ? eq(movies.libraryId, libraryId) : and(eq(movies.libraryId, libraryId), eq(movies.matchStatus, 'pending')))
            .all()
            .map((m) => m.id)
        : [];
      const showTargets = lib.type === 'shows'
        ? this.db
            .select({ id: shows.id })
            .from(shows)
            .where(opts.refreshMetadata ? eq(shows.libraryId, libraryId) : and(eq(shows.libraryId, libraryId), eq(shows.matchStatus, 'pending')))
            .all()
            .map((s) => s.id)
        : [];
      const total = movieTargets.length + showTargets.length + showSeasonsToRefresh.size;
      let done = 0;
      report({ phase: 'metadata', processed: 0, total });
      for (const id of movieTargets) {
        const r = await this.metadata.matchMovie(id, opts.refreshMetadata);
        if (r === 'matched') summary.metadataMatched++;
        if (r === 'unmatched') summary.metadataUnmatched++;
        report({ phase: 'metadata', processed: ++done, total });
      }
      for (const id of showTargets) {
        const r = await this.metadata.matchShow(id, opts.refreshMetadata);
        if (r === 'matched') summary.metadataMatched++;
        if (r === 'unmatched') summary.metadataUnmatched++;
        report({ phase: 'metadata', processed: ++done, total });
      }
      if (!opts.refreshMetadata) {
        for (const [showId, set] of showSeasonsToRefresh) {
          if (!showTargets.includes(showId)) await this.metadata.refreshShowSeasons(showId, [...set]);
          report({ phase: 'metadata', processed: ++done, total });
        }
      }
      if (summary.metadataMatched + summary.metadataUnmatched > 0) log.info(`Metadata updated: ${summary.metadataMatched} matched, ${summary.metadataUnmatched} need review`);
    } else if (newMovieIds.size + newShowIds.size > 0) {
      log.info('TMDB is not configured — new items use names from their files. Add a TMDB key in Admin → Metadata.');
    }

    // Titles that came back (e.g. a better release that arrived after the old one was removed)
    // get their watch history, favorites and lists back. After metadata, so TMDB ids can match.
    let restored = 0;
    if (this.replacements.hasRetired(libraryId)) {
      for (const id of newMovieIds) if (this.replacements.restoreMovie(id)) restored++;
      for (const id of newShowIds) this.replacements.restoreShow(id);
      for (const id of newEpisodeIds) if (this.replacements.restoreEpisode(id)) restored++;
    }
    if (restored) log.info(`Recognised ${restored} returning or replaced item(s) in ${lib.name}`);
    this.replacements.purge();

    summary.durationMs = Date.now() - started;
    report({ phase: 'done', processed: candidates.length, total: candidates.length });
    log.info(
      `Library scan completed: ${lib.name} — ${summary.added} added, ${summary.updated} updated, ${summary.removed} removed, ${summary.unchanged} unchanged in ${(summary.durationMs / 1000).toFixed(1)}s`,
    );
    return summary;
  }

  /** Missing files that may only be away with their drive (see emptied-folders.ts), unless that was confirmed. */
  private awayFiles<F extends typeof mediaFiles.$inferSelect>(lib: { id: number; path: string }, missing: F[], seen: Set<string>, confirmed: string[]): { files: F[]; folders: string[] } {
    const itemOf = (f: { movieId: number | null; episodeId: number | null }) => (f.movieId ? `movie:${f.movieId}` : f.episodeId ? `episode:${f.episodeId}` : null);
    // Movies and episodes with a file that is still there.
    const present = new Set<string | null>();
    for (const f of this.db.select({ path: mediaFiles.path, movieId: mediaFiles.movieId, episodeId: mediaFiles.episodeId }).from(mediaFiles).where(eq(mediaFiles.libraryId, lib.id)).all()) {
      if (seen.has(f.path)) present.add(itemOf(f));
    }
    const showOf = new Map(this.db.select({ id: episodes.id, showId: episodes.showId }).from(episodes).innerJoin(shows, eq(shows.id, episodes.showId)).where(eq(shows.libraryId, lib.id)).all().map((e) => [e.id, e.showId]));
    return awayFiles(
      lib.path,
      missing,
      (f) => {
        const item = itemOf(f);
        if (item && present.has(item)) return null;
        return f.episodeId ? `show:${showOf.get(f.episodeId)}` : (item ?? f.path);
      },
      confirmed,
    );
  }

  private linkMovie(libraryId: number, root: string, file: string): { id: number; created: boolean } {
    const parsed = parseMoviePath(path.relative(root, file));
    const groupKey = parsed.tmdbId ? `tmdb:${parsed.tmdbId}` : `${normalizeTitle(parsed.title)}|${parsed.year ?? ''}`;
    const byKey = this.db
      .select({ id: movies.id })
      .from(movies)
      .where(and(eq(movies.libraryId, libraryId), eq(movies.groupKey, groupKey)))
      .get();
    if (byKey) return { id: byKey.id, created: false };
    if (parsed.tmdbId) {
      const byTmdb = this.db
        .select({ id: movies.id })
        .from(movies)
        .where(and(eq(movies.libraryId, libraryId), eq(movies.tmdbId, parsed.tmdbId)))
        .get();
      if (byTmdb) return { id: byTmdb.id, created: false };
    }
    const row = this.db
      .insert(movies)
      .values({
        libraryId,
        groupKey,
        title: parsed.title,
        sortTitle: sortTitle(parsed.title),
        year: parsed.year,
        parsedTitle: parsed.title,
        parsedYear: parsed.year,
        tmdbId: parsed.tmdbId,
        matchStatus: 'pending',
      })
      .returning({ id: movies.id })
      .get();
    return { id: row.id, created: true };
  }

  private linkEpisode(
    libraryId: number,
    root: string,
    file: string,
  ): { showId: number; episodeId: number; season: number; showCreated: boolean; episodeCreated: boolean } | null {
    const parsed = parseEpisodePath(path.relative(root, file));
    if (!parsed) return null;
    const groupKey = parsed.showTmdbId ? `tmdb:${parsed.showTmdbId}` : `${normalizeTitle(parsed.showTitle)}|${parsed.showYear ?? ''}`;
    let showCreated = false;
    let show = this.db
      .select({ id: shows.id })
      .from(shows)
      .where(and(eq(shows.libraryId, libraryId), eq(shows.groupKey, groupKey)))
      .get();
    if (!show) {
      show = this.db
        .insert(shows)
        .values({
          libraryId,
          groupKey,
          title: parsed.showTitle,
          sortTitle: sortTitle(parsed.showTitle),
          year: parsed.showYear,
          parsedTitle: parsed.showTitle,
          parsedYear: parsed.showYear,
          tmdbId: parsed.showTmdbId,
          matchStatus: 'pending',
        })
        .returning({ id: shows.id })
        .get();
      showCreated = true;
    }
    const season =
      this.db
        .select({ id: seasons.id })
        .from(seasons)
        .where(and(eq(seasons.showId, show.id), eq(seasons.seasonNumber, parsed.season)))
        .get() ??
      this.db
        .insert(seasons)
        .values({ showId: show.id, seasonNumber: parsed.season, name: parsed.season === 0 ? 'Specials' : `Season ${parsed.season}` })
        .returning({ id: seasons.id })
        .get();
    let episodeCreated = false;
    let episode = this.db
      .select({ id: episodes.id })
      .from(episodes)
      .where(and(eq(episodes.showId, show.id), eq(episodes.seasonNumber, parsed.season), eq(episodes.episodeNumber, parsed.episode)))
      .get();
    if (!episode) {
      episode = this.db
        .insert(episodes)
        .values({
          showId: show.id,
          seasonId: season.id,
          seasonNumber: parsed.season,
          episodeNumber: parsed.episode,
          title: parsed.episodeTitle,
        })
        .returning({ id: episodes.id })
        .get();
      episodeCreated = true;
      this.db.update(shows).set({ lastEpisodeAddedAt: Date.now() }).where(eq(shows.id, show.id)).run();
    }
    return { showId: show.id, episodeId: episode.id, season: parsed.season, showCreated, episodeCreated };
  }

  /**
   * Reads the subtitle files next to one video again (after Bazarr added or changed one), without
   * scanning the whole library.
   */
  async refreshSubtitles(fileId: number): Promise<void> {
    const file = this.db.select({ path: mediaFiles.path }).from(mediaFiles).where(eq(mediaFiles.id, fileId)).get();
    if (!file) return;
    const entries = await fsp.readdir(path.dirname(file.path), { withFileTypes: true });
    this.syncSubtitles(
      fileId,
      file.path,
      entries.filter((e) => (e.isFile() || e.isSymbolicLink()) && !e.name.startsWith('.') && isSubtitleFile(e.name)).map((e) => e.name),
    );
  }

  /** Keeps the external subtitle list for a video in sync with the files next to it. */
  private syncSubtitles(fileId: number, videoPath: string, siblings: string[]): void {
    const dir = path.dirname(videoPath);
    const base = path.basename(videoPath, path.extname(videoPath));
    const wanted = siblings
      .map((name) => ({ name, info: parseSubtitleName(base, name) }))
      .filter((s): s is { name: string; info: NonNullable<ReturnType<typeof parseSubtitleName>> } => s.info !== null);
    const current = this.db.select().from(subtitles).where(eq(subtitles.mediaFileId, fileId)).all();
    const wantedPaths = new Set(wanted.map((w) => path.join(dir, w.name)));
    for (const row of current) {
      if (!wantedPaths.has(row.path)) this.db.delete(subtitles).where(eq(subtitles.id, row.id)).run();
    }
    const have = new Set(current.map((r) => r.path));
    for (const w of wanted) {
      const full = path.join(dir, w.name);
      if (have.has(full)) continue;
      this.db
        .insert(subtitles)
        .values({
          mediaFileId: fileId,
          path: full,
          format: path.extname(w.name).toLowerCase() === '.vtt' ? 'vtt' : 'srt',
          language: w.info.language,
          label: w.info.label,
          forced: w.info.forced,
        })
        .onConflictDoNothing()
        .run();
    }
  }

  /**
   * Removes movies/episodes/seasons/shows that no longer have any files. Their user data is set
   * aside first, so it comes back if the title reappears (see ReplacementTracker).
   */
  cleanupOrphans(libraryId: number, lastFiles = new Map<string, FileSnapshot>()): void {
    // What goes, so its data can move to the same title in another library afterwards.
    const gone: Parameters<ReplacementTracker['adoptElsewhere']>[0] = { movies: [], shows: [], episodes: [] };
    try {
      this.removeOrphans(libraryId, lastFiles, gone);
    } finally {
      if (gone.movies.length + gone.shows.length + gone.episodes.length) {
        const adopted = this.replacements.adoptElsewhere(gone);
        if (adopted) log.info(`Moved the watch history of ${adopted} item(s) to the same title in another library`);
      }
    }
  }

  private removeOrphans(libraryId: number, lastFiles: Map<string, FileSnapshot>, gone: Parameters<ReplacementTracker['adoptElsewhere']>[0]): void {
    const noMovieFiles = notExists(this.db.select({ x: sql`1` }).from(mediaFiles).where(eq(mediaFiles.movieId, movies.id)));
    const orphanMovieRows = this.db.select({ id: movies.id, libraryId: movies.libraryId, groupKey: movies.groupKey, tmdbId: movies.tmdbId }).from(movies).where(and(eq(movies.libraryId, libraryId), noMovieFiles)).all();
    const orphanMovies = orphanMovieRows.map((m) => m.id);
    gone.movies.push(...orphanMovieRows);
    if (orphanMovies.length) {
      this.replacements.retireMovies(orphanMovies, lastFiles);
      for (let i = 0; i < orphanMovies.length; i += 500) this.db.delete(movies).where(inArray(movies.id, orphanMovies.slice(i, i + 500))).run();
    }

    const showIds = this.db.select({ id: shows.id }).from(shows).where(eq(shows.libraryId, libraryId)).all().map((s) => s.id);
    if (showIds.length === 0) return;
    const noEpisodeFiles = notExists(this.db.select({ x: sql`1` }).from(mediaFiles).where(eq(mediaFiles.episodeId, episodes.id)));
    for (let i = 0; i < showIds.length; i += 500) {
      const chunk = showIds.slice(i, i + 500);
      const orphanEpisodeRows = this.db
        .select({ id: episodes.id, s: episodes.seasonNumber, e: episodes.episodeNumber, libraryId: shows.libraryId, groupKey: shows.groupKey, tmdbId: shows.tmdbId })
        .from(episodes)
        .innerJoin(shows, eq(shows.id, episodes.showId))
        .where(and(inArray(episodes.showId, chunk), noEpisodeFiles))
        .all();
      const orphanEpisodes = orphanEpisodeRows.map((e) => e.id);
      gone.episodes.push(...orphanEpisodeRows);
      if (orphanEpisodes.length) {
        this.replacements.retireEpisodes(orphanEpisodes, lastFiles);
        for (let j = 0; j < orphanEpisodes.length; j += 500) this.db.delete(episodes).where(inArray(episodes.id, orphanEpisodes.slice(j, j + 500))).run();
      }
      this.db
        .delete(seasons)
        .where(and(inArray(seasons.showId, chunk), notExists(this.db.select({ x: sql`1` }).from(episodes).where(eq(episodes.seasonId, seasons.id)))))
        .run();
      const orphanShowRows = this.db
        .select({ id: shows.id, libraryId: shows.libraryId, groupKey: shows.groupKey, tmdbId: shows.tmdbId })
        .from(shows)
        .where(and(inArray(shows.id, chunk), notExists(this.db.select({ x: sql`1` }).from(episodes).where(eq(episodes.showId, shows.id)))))
        .all();
      const orphanShows = orphanShowRows.map((s) => s.id);
      gone.shows.push(...orphanShowRows);
      if (orphanShows.length) {
        this.replacements.retireShows(orphanShows);
        this.db.delete(shows).where(inArray(shows.id, orphanShows)).run();
      }
    }
  }

  /** Media files not linked to anything (e.g. unparseable episode names), for admin diagnostics. */
  unlinkedFiles(libraryId: number) {
    return this.db
      .select({ id: mediaFiles.id, path: mediaFiles.path })
      .from(mediaFiles)
      .where(and(eq(mediaFiles.libraryId, libraryId), isNull(mediaFiles.movieId), isNull(mediaFiles.episodeId)))
      .all();
  }

  /** Files whose probe failed, for admin diagnostics. */
  failedFiles(libraryId: number) {
    return this.db
      .select({ id: mediaFiles.id, path: mediaFiles.path, error: mediaFiles.probeError })
      .from(mediaFiles)
      .where(and(eq(mediaFiles.libraryId, libraryId), or(sql`${mediaFiles.probeError} IS NOT NULL`)))
      .all();
  }
}
