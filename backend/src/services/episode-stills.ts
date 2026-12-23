import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { libraries, mediaFiles } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { LOCAL_ONLY } from '../playback/local-input.js';
import { isHdr, toneMapFilter } from '../playback/transcode.js';
import { resolveMediaPath } from './paths.js';
import { thumbnailVersion } from './thumbnails.js';

const log = createLogger('episode-stills');

/**
 * Where in the episode a picture is looked for, as a part of its length: after the recap and the
 * intro, and early enough not to give the ending away. The next place only when the one before is
 * (nearly) black or empty.
 */
export const STILL_POINTS = [0.15, 0.25, 0.35, 0.5, 0.65];
/** Widths of the two pictures that are kept: for lists, and for a large card or background. */
const SMALL_WIDTH = 500;
const LARGE_WIDTH = 1280;
/** The same picture very small and grey, to judge whether there is something to see. */
const GREY_WIDTH = 32;
const GREY_HEIGHT = 18;
/** One place in a file takes well under a second; a sleeping NAS needs some seconds to wake up. */
const TIMEOUT_MS = 30_000;
/** An episode no picture could be made of is tried again after this long. */
const RETRY_MS = 60 * 60_000;

type FileRow = Pick<typeof mediaFiles.$inferSelect, 'id' | 'size' | 'mtimeMs' | 'durationSec' | 'videoCodec'>;

/**
 * The picture path of an episode TMDB has no still of: a frame of its own file, served by the same
 * route as other artwork (/api/images/<size>/…). TMDB's names never have a dash, so they cannot be
 * mixed up. The version is in the name: a replaced file gets a new picture. Null when no file has a
 * picture to take.
 */
export function ownStillPath(files: FileRow[]): string | null {
  const f = files.find((x) => x.videoCodec && x.durationSec && x.durationSec > 0);
  return f ? `/episode-${f.id}-${thumbnailVersion(f)}.jpg` : null;
}

export function parseOwnStill(name: string): { fileId: number; version: string } | null {
  const m = /^episode-(\d{1,15})-(\d+-\d+)\.jpg$/.exec(name);
  return m ? { fileId: Number(m[1]), version: m[2]! } : null;
}

/** ownStillPath for one episode (its best file). */
export function episodeStill(db: DB, episodeId: number): string | null {
  return ownStillPath(
    db
      .select({ id: mediaFiles.id, size: mediaFiles.size, mtimeMs: mediaFiles.mtimeMs, durationSec: mediaFiles.durationSec, videoCodec: mediaFiles.videoCodec })
      .from(mediaFiles)
      .where(eq(mediaFiles.episodeId, episodeId))
      .orderBy(desc(mediaFiles.height), desc(mediaFiles.size))
      .all(),
  );
}

/** How much there is to see: brightness and contrast of a small grey picture (0 to 255). */
export function pictureQuality(grey: Uint8Array): { good: boolean; score: number } {
  if (!grey.length) return { good: false, score: 0 };
  const mean = grey.reduce((sum, v) => sum + v, 0) / grey.length;
  const spread = Math.sqrt(grey.reduce((sum, v) => sum + (v - mean) ** 2, 0) / grey.length);
  // Black, a title on black, a white flash or one even colour are passed over.
  return { good: mean >= 35 && mean <= 225 && spread >= 15, score: spread + Math.min(mean, 60) };
}

/**
 * Takes the keyframe just before `at` (no other picture is decoded): a large and a small JPEG, and the
 * tiny grey one on stdout. HDR is tone mapped after scaling down, so its colours are not flat.
 */
export function stillArgs(input: string, at: number, large: string, small: string, toneMap: string | null): string[] {
  const shape = (width: number) => `scale=w='trunc(min(${width},iw*sar)/2)*2':h='trunc(ow/dar/2)*2',setsar=1`;
  return [
    '-nostdin', '-v', 'error', '-y',
    '-noaccurate_seek', '-ss', at.toFixed(3), '-skip_frame', 'nokey', '-threads', '1',
    ...LOCAL_ONLY, '-i', input,
    '-filter_complex',
    `[0:v:0]${shape(LARGE_WIDTH)}${toneMap ? `,${toneMap}` : ''},split=3[l][b][c];[b]${shape(SMALL_WIDTH)}[s];[c]scale=${GREY_WIDTH}:${GREY_HEIGHT},format=gray[g]`,
    '-map', '[l]', '-frames:v', '1', '-q:v', '4', '-f', 'mjpeg', large,
    '-map', '[s]', '-frames:v', '1', '-q:v', '4', '-f', 'mjpeg', small,
    '-map', '[g]', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1',
  ];
}

/**
 * Pictures of episodes TMDB has none of, taken from the episode itself the first time someone sees
 * the list, and kept in the cache folder. One at a time, below the priority of playback.
 */
export class EpisodeStills {
  private readonly making = new Map<string, Promise<boolean>>();
  private readonly failedAt = new Map<string, number>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: DB,
    private readonly ffmpegPath: string,
    readonly dir: string,
    /** Whether this server's FFmpeg can turn HDR into SDR (asked only for an HDR episode). */
    private readonly canToneMap: () => Promise<boolean>,
    private readonly now: () => number = Date.now,
  ) {}

  private file(name: string, large: boolean): string {
    return path.join(this.dir, `${name}-${large ? 'large' : 'small'}.jpg`);
  }

  /** The picture of a file at this size, made first when needed; null when the file changed or nothing can be taken from it. */
  async get(fileId: number, version: string, size: string): Promise<string | null> {
    const row = this.db
      .select({ f: mediaFiles, root: libraries.path })
      .from(mediaFiles)
      .innerJoin(libraries, eq(libraries.id, mediaFiles.libraryId))
      .where(eq(mediaFiles.id, fileId))
      .get();
    if (!row?.f.episodeId || !row.f.durationSec || thumbnailVersion(row.f) !== version) return null;
    const name = `${fileId}-${version}`;
    const target = this.file(name, size === 'original' || Number(size.slice(1)) > SMALL_WIDTH);
    if (fs.existsSync(target)) return target;
    if (this.now() - (this.failedAt.get(name) ?? -Infinity) < RETRY_MS) return null;
    let job = this.making.get(name);
    if (!job) {
      job = this.last.then(() => this.make(name, row.f, row.root)).finally(() => this.making.delete(name));
      this.making.set(name, job);
      this.last = job.catch(() => {});
    }
    return (await job) ? target : null;
  }

  private async make(name: string, f: typeof mediaFiles.$inferSelect, root: string): Promise<boolean> {
    const input = resolveMediaPath(root, f.path);
    // The drive is away: nothing wrong with the file, so it may be asked again at once.
    if (!input) return false;
    const tmp = path.join(this.dir, `.${name}.tmp`);
    try {
      const toneMap = isHdr(f.videoRange) && (await this.canToneMap()) ? toneMapFilter(f.videoRange) : null;
      await fsp.rm(tmp, { recursive: true, force: true });
      await fsp.mkdir(tmp, { recursive: true });
      let best: { score: number; at: number } | null = null;
      for (const [i, point] of STILL_POINTS.entries()) {
        const grey = await this.run(stillArgs(input, f.durationSec! * point, path.join(tmp, `${i}-large.jpg`), path.join(tmp, `${i}-small.jpg`), toneMap));
        const { good, score } = pictureQuality(grey);
        if (!best || score > best.score) best = { score, at: i };
        if (good) {
          best = { score, at: i };
          break;
        }
      }
      // Dark everywhere: the clearest one, unless there is nothing at all to see.
      if (!best || best.score < 20) throw new Error('no picture with something to see');
      await fsp.rename(path.join(tmp, `${best.at}-small.jpg`), this.file(name, false));
      await fsp.rename(path.join(tmp, `${best.at}-large.jpg`), this.file(name, true));
      this.failedAt.delete(name);
      return true;
    } catch (err) {
      if (this.failedAt.size >= 5000) this.failedAt.clear();
      this.failedAt.set(name, this.now());
      log.warn(`Could not take a picture from ${f.path}: ${(err as Error).message}`);
      return false;
    } finally {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  }

  private run(args: string[]): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      if (child.pid) {
        try {
          os.setPriority(child.pid, 10);
        } catch {
          /* best effort */
        }
      }
      const out: Buffer[] = [];
      let err = '';
      const timer = setTimeout(() => {
        err = 'FFmpeg took too long';
        child.kill('SIGKILL');
      }, TIMEOUT_MS);
      timer.unref?.();
      child.stdout.on('data', (c: Buffer) => out.push(c));
      child.stderr.on('data', (c: Buffer) => {
        if (err.length < 2000) err += c.toString();
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(Buffer.concat(out));
        else reject(new Error(err.trim() || `FFmpeg exited with ${code}`));
      });
    });
  }

  /** Removes the pictures of files that left the library or were replaced. */
  async prune(): Promise<number> {
    const current = new Set(this.db.select({ id: mediaFiles.id, size: mediaFiles.size, mtimeMs: mediaFiles.mtimeMs }).from(mediaFiles).all().map((f) => `${f.id}-${thumbnailVersion(f)}`));
    let removed = 0;
    for (const file of await fsp.readdir(this.dir).catch(() => [] as string[])) {
      // Pictures, and what a run that was cut off (a restart) left behind.
      const m = /^(.+)-(?:large|small)\.jpg$/.exec(file);
      const left = /^\.(.+)\.tmp$/.exec(file);
      if (m ? current.has(m[1]!) : !left || this.making.has(left[1]!)) continue;
      await fsp.rm(path.join(this.dir, file), { recursive: true, force: true });
      removed++;
    }
    return removed;
  }
}
