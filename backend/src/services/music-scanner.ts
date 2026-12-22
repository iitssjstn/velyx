import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { musicAlbums, musicArtists, musicTracks, type libraries } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { awayFiles, confirmedFolders, isConfirmed } from './emptied-folders.js';
import { coverAmong, isAudioFile, musicKey, musicSortName, type AudioInfo } from './music-tags.js';
import type { ScanOptions, ScanSummary } from './scanner.js';

const log = createLogger('music-scanner');

const SKIP_DIRS = new Set(['@eadir', '#recycle', '$recycle.bin', 'lost+found', '.trash', '.trashes', 'system volume information']);

export type LibraryAudioProber = (file: string, libraryRoot: string) => Promise<AudioInfo>;

interface Found {
  tracks: string[];
  /** The cover picture of each folder that has one (full path). */
  covers: Map<string, string>;
  unreadable: string[];
}

const isGone = (err: unknown) => ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException)?.code ?? '');

async function discover(root: string): Promise<Found> {
  const tracks: string[] = [];
  const covers = new Map<string, string>();
  const unreadable: string[] = [];
  const visited = new Set<string>();
  async function walk(dir: string): Promise<void> {
    let real: string;
    try {
      real = await fsp.realpath(dir);
    } catch (err) {
      if (!isGone(err)) unreadable.push(dir);
      return;
    }
    if (visited.has(real)) return;
    visited.add(real);
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      log.warn(`Cannot read folder ${dir}`, err);
      if (!isGone(err)) unreadable.push(dir);
      return;
    }
    const files: string[] = [];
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
          if (!isGone(err)) unreadable.push(full);
          continue;
        }
      }
      if (isDir) {
        if (!SKIP_DIRS.has(entry.name.toLowerCase())) await walk(full);
      } else if (isFile) {
        files.push(entry.name);
        if (isAudioFile(entry.name)) tracks.push(full);
      }
    }
    const cover = coverAmong(files);
    if (cover) covers.set(dir, path.join(dir, cover));
  }
  await walk(root);
  tracks.sort();
  return { tracks, covers, unreadable };
}

/**
 * Scans a music library: every audio file becomes a track, grouped into albums (album artist +
 * album title from the tags, the folders as a fallback) and artists. Unchanged files are not read
 * again. Like the video scanner, an empty folder keeps what is known (an unmounted drive looks the same).
 */
export class MusicScanner {
  constructor(
    private readonly db: DB,
    private readonly probe: LibraryAudioProber,
  ) {}

  async scan(lib: typeof libraries.$inferSelect, opts: ScanOptions, summary: ScanSummary): Promise<void> {
    const report = opts.onProgress;
    const found = await discover(lib.path);
    summary.found = found.tracks.length;
    log.info(`Found ${found.tracks.length} audio files in ${lib.name}`);
    const existing = new Map(this.db.select().from(musicTracks).where(eq(musicTracks.libraryId, lib.id)).all().map((t) => [t.path, t]));
    const seen = new Set<string>();
    let processed = 0;
    report?.({ phase: 'analyzing', processed: 0, total: found.tracks.length });

    for (const file of found.tracks) {
      seen.add(file);
      await opts.checkpoint?.();
      report?.({ phase: 'analyzing', processed, total: found.tracks.length, currentFile: path.relative(lib.path, file) });
      try {
        const st = await fsp.stat(file);
        const prev = existing.get(file);
        const unchanged = !opts.full && prev && prev.size === st.size && prev.mtimeMs === Math.floor(st.mtimeMs) && !prev.probeError;
        if (unchanged) {
          summary.unchanged++;
        } else {
          let info: AudioInfo | null = null;
          let probeError: string | null = null;
          try {
            info = await this.probe(file, lib.path);
          } catch (err) {
            probeError = (err as Error).message.slice(0, 500);
            summary.failed++;
            log.warn(`Could not read ${file}`, err);
          }
          if (!info) {
            // Unreadable: kept out of albums (nothing to play), but remembered so it is not read on every scan.
            if (prev) this.db.update(musicTracks).set({ probeError, size: st.size, mtimeMs: Math.floor(st.mtimeMs), updatedAt: Date.now() }).where(eq(musicTracks.id, prev.id)).run();
          } else {
            this.store(lib, file, st, info, prev?.id ?? null);
            if (prev) summary.updated++;
            else summary.added++;
          }
        }
      } catch (err) {
        summary.failed++;
        log.error(`Failed to process ${file}`, err);
      }
      processed++;
    }

    report?.({ phase: 'cleaning', processed: 0, total: 0 });
    const inside = (file: string) => found.unreadable.some((dir) => file === dir || file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep));
    const notSeen = [...existing.values()].filter((t) => !seen.has(t.path));
    let missing = notSeen.filter((t) => !inside(t.path));
    const confirmed = confirmedFolders(lib, opts.confirmEmpty);
    if (found.tracks.length === 0 && existing.size > 0 && !isConfirmed(lib.path, confirmed)) {
      log.warn(`No music found in ${lib.path} but ${existing.size} tracks are known — keeping them in case the drive is not mounted`);
      summary.keptEmpty = existing.size;
      summary.emptyFolders = [lib.path];
      missing = [];
    } else if (missing.length) {
      // A folder below this one that is there but empty: a drive that fell away looks like that. Albums
      // that still have tracks elsewhere moved, or lost a few.
      const present = new Set(this.db.select({ path: musicTracks.path, albumId: musicTracks.albumId }).from(musicTracks).where(eq(musicTracks.libraryId, lib.id)).all().filter((t) => seen.has(t.path)).map((t) => t.albumId));
      const away = awayFiles(lib.path, missing, (t) => (present.has(t.albumId) ? null : String(t.albumId)), confirmed);
      if (away.files.length) {
        log.warn(`Keeping ${away.files.length} tracks in ${lib.name}: their folder is empty, in case its drive is not mounted (${away.folders.slice(0, 3).join(', ')})`);
        summary.keptEmpty = away.files.length;
        summary.emptyFolders = away.folders;
        const kept = new Set(away.files.map((t) => t.id));
        missing = missing.filter((t) => !kept.has(t.id));
      }
    }
    if (missing.length) {
      const ids = missing.map((t) => t.id);
      for (let i = 0; i < ids.length; i += 500) this.db.delete(musicTracks).where(inArray(musicTracks.id, ids.slice(i, i + 500))).run();
      summary.removed = missing.length;
      log.info(`Removed ${missing.length} missing tracks from ${lib.name}`);
    }
    this.tidy(lib.id, found.covers);
  }

  private artist(libraryId: number, name: string, mbid: string | null = null): number {
    const key = musicKey(name);
    const row = this.db.select({ id: musicArtists.id, mbid: musicArtists.mbid }).from(musicArtists).where(and(eq(musicArtists.libraryId, libraryId), eq(musicArtists.key, key))).get();
    if (row) {
      if (mbid && !row.mbid) this.db.update(musicArtists).set({ mbid }).where(eq(musicArtists.id, row.id)).run();
      return row.id;
    }
    return this.db.insert(musicArtists).values({ libraryId, key, name, sortName: musicSortName(name), mbid }).returning({ id: musicArtists.id }).get().id;
  }

  private store(lib: { id: number; path: string }, file: string, st: fs.Stats, info: AudioInfo, prevId: number | null) {
    const tags = info.tags;
    // A compilation (by its tag, or "Various Artists") is one album, whoever plays on each track.
    const various = tags.compilation || ['various artists', 'various', 'va', 'diverse artiesten'].includes(musicKey(tags.albumArtist));
    const albumArtistName = various ? 'Various Artists' : tags.albumArtist;
    const albumArtistId = this.artist(lib.id, albumArtistName, various ? null : tags.albumArtistMbid);
    const trackArtistId = musicKey(tags.artist) === musicKey(albumArtistName) ? albumArtistId : this.artist(lib.id, tags.artist);
    const albumKey = musicKey(tags.album);
    let album = this.db
      .select()
      .from(musicAlbums)
      .where(and(eq(musicAlbums.libraryId, lib.id), eq(musicAlbums.artistId, albumArtistId), eq(musicAlbums.key, albumKey)))
      .get();
    if (!album) {
      album = this.db
        .insert(musicAlbums)
        .values({ libraryId: lib.id, artistId: albumArtistId, key: albumKey, title: tags.album, sortTitle: musicSortName(tags.album), year: tags.year, genre: tags.genre, compilation: various, mbid: tags.releaseGroupId })
        .returning()
        .get();
    } else if ((!album.year && tags.year) || (!album.genre && tags.genre) || (!album.mbid && tags.releaseGroupId)) {
      this.db
        .update(musicAlbums)
        .set({ year: album.year ?? tags.year, genre: album.genre ?? tags.genre, mbid: album.mbid ?? tags.releaseGroupId })
        .where(eq(musicAlbums.id, album.id))
        .run();
    }
    const values = {
      libraryId: lib.id,
      albumId: album.id,
      artistId: trackArtistId,
      artistName: tags.artist,
      title: tags.title,
      disc: tags.disc,
      number: tags.number,
      year: tags.year,
      genre: tags.genre,
      durationSec: info.durationSec,
      path: file,
      size: st.size,
      mtimeMs: Math.floor(st.mtimeMs),
      codec: info.codec,
      container: info.container,
      bitrate: info.bitrate,
      sampleRate: info.sampleRate,
      bitDepth: info.bitDepth,
      channels: info.channels,
      hasPicture: info.hasPicture,
      probeError: null,
      updatedAt: Date.now(),
    };
    if (prevId) this.db.update(musicTracks).set(values).where(eq(musicTracks.id, prevId)).run();
    else this.db.insert(musicTracks).values(values).run();
  }

  /** Albums and artists without tracks go; every album gets its cover (a picture in its folder, else one inside a track). */
  private tidy(libraryId: number, covers: Map<string, string>) {
    this.db
      .delete(musicAlbums)
      .where(and(eq(musicAlbums.libraryId, libraryId), notExists(this.db.select({ x: sql`1` }).from(musicTracks).where(eq(musicTracks.albumId, musicAlbums.id)))))
      .run();
    this.db
      .delete(musicArtists)
      .where(
        and(
          eq(musicArtists.libraryId, libraryId),
          notExists(this.db.select({ x: sql`1` }).from(musicTracks).where(eq(musicTracks.artistId, musicArtists.id))),
          notExists(this.db.select({ x: sql`1` }).from(musicAlbums).where(eq(musicAlbums.artistId, musicArtists.id))),
        ),
      )
      .run();
    const albums = this.db.select({ id: musicAlbums.id, coverFile: musicAlbums.coverFile, coverTrackId: musicAlbums.coverTrackId }).from(musicAlbums).where(eq(musicAlbums.libraryId, libraryId)).all();
    for (const album of albums) {
      const tracks = this.db.select({ id: musicTracks.id, path: musicTracks.path, hasPicture: musicTracks.hasPicture }).from(musicTracks).where(eq(musicTracks.albumId, album.id)).orderBy(musicTracks.disc, musicTracks.number).all();
      const file = tracks.map((t) => covers.get(path.dirname(t.path))).find(Boolean) ?? null;
      const inside = file ? null : (tracks.find((t) => t.hasPicture)?.id ?? null);
      if (file !== album.coverFile || inside !== album.coverTrackId) {
        this.db.update(musicAlbums).set({ coverFile: file, coverTrackId: inside }).where(eq(musicAlbums.id, album.id)).run();
      }
    }
  }
}
