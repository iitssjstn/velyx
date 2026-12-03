import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { libraries, mediaFiles } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { LOCAL_ONLY } from '../playback/local-input.js';
import { resolveMediaPath } from './paths.js';

const log = createLogger('thumbnails');

/** One picture every this many seconds of video. */
export const THUMB_INTERVAL_SEC = 10;
/** Width of one picture (the height follows the picture's shape). */
export const THUMB_WIDTH = 240;
/** Pictures per sheet: one image of 10 × 10 pictures, so a two-hour film is 8 images. */
export const THUMB_COLUMNS = 10;
export const THUMB_ROWS = 10;

/** Outside the maintenance window the server has to be quiet this long before work starts. */
const QUIET_MS = 15 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const CHECK_MS = 5 * 1000;
/** Reading slower than this (bytes per second) is given up; never sooner than ten minutes. */
const MIN_BYTES_PER_SEC = 2 * 1024 * 1024;
const MIN_TIMEOUT_MS = 10 * 60 * 1000;

/** What the player needs to show the picture for a time on the seek bar. */
export interface ThumbnailIndex {
  /** Seconds between pictures: picture n shows the keyframe at or just before n × interval. */
  interval: number;
  /** Size of one picture in the sheet. */
  width: number;
  height: number;
  columns: number;
  rows: number;
  /** Pictures in all. */
  count: number;
  /** Number of sheets (0.jpg, 1.jpg, …). */
  sheets: number;
}

/** The version of a file the pictures were made from: made again once the file changes. */
export const thumbnailVersion = (f: { size: number; mtimeMs: number }): string => `${f.size}-${Math.floor(f.mtimeMs)}`;

/**
 * FFmpeg reads only the keyframes (no other picture is decoded, so even a 4K film costs little), one
 * per interval (the last one at or before that time), scales them small and packs them into sheets;
 * the last sheet may be part empty.
 */
export function thumbnailArgs(input: string, outPattern: string): string[] {
  return [
    '-nostdin', '-v', 'error',
    '-skip_frame', 'nokey', '-threads', '1',
    ...LOCAL_ONLY, '-i', input,
    '-an', '-sn', '-dn', '-threads', '1',
    '-vf', `fps=1/${THUMB_INTERVAL_SEC}:round=down,scale=${THUMB_WIDTH}:trunc(ow/dar/2)*2,setsar=1,tile=${THUMB_COLUMNS}x${THUMB_ROWS}`,
    '-q:v', '6', '-f', 'image2', '-start_number', '0', '-y', outPattern,
  ];
}

/** Width and height of a JPEG image (from its frame header); null when it is not one. */
export function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1]!;
    // Fill bytes and markers without a length.
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    // Start of frame (baseline, progressive, …), not DHT (c4), JPG (c8) or DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

/** Making the pictures was asked to stop (someone started watching). */
export class ThumbnailsStopped extends Error {
  constructor() {
    super('Making the preview pictures was stopped');
  }
}

/**
 * The pictures of every file, in the data folder: `<dir>/<file id>/<version>/` with `index.json` and
 * the sheets. A changed file gets a new version (the old one is removed); a file that left the
 * library loses its folder (`prune`).
 */
export class ThumbnailStore {
  constructor(
    private readonly ffmpegPath: string,
    readonly dir: string,
  ) {}

  private folder(fileId: number, version: string): string {
    return path.join(this.dir, String(fileId), version);
  }

  ready(fileId: number, file: { size: number; mtimeMs: number }): boolean {
    return fs.existsSync(path.join(this.folder(fileId, thumbnailVersion(file)), 'index.json'));
  }

  index(fileId: number, file: { size: number; mtimeMs: number }): ThumbnailIndex | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.folder(fileId, thumbnailVersion(file)), 'index.json'), 'utf8')) as ThumbnailIndex;
    } catch {
      return null;
    }
  }

  /** The file of one sheet, or null when there is none for this version. */
  sheet(fileId: number, version: string, n: number): string | null {
    if (!/^\d+-\d+$/.test(version) || !Number.isInteger(n) || n < 0) return null;
    const file = path.join(this.folder(fileId, version), `${n}.jpg`);
    return fs.existsSync(file) ? file : null;
  }

  /** Makes the pictures of one file. Stopping (the signal) leaves nothing behind. */
  async make(fileId: number, file: { size: number; mtimeMs: number; durationSec: number | null }, input: string, signal?: AbortSignal): Promise<ThumbnailIndex> {
    if (signal?.aborted) throw new ThumbnailsStopped();
    const version = thumbnailVersion(file);
    const tmp = path.join(this.dir, `.${fileId}-${version}.${process.pid}.tmp`);
    await fsp.rm(tmp, { recursive: true, force: true });
    await fsp.mkdir(tmp, { recursive: true });
    try {
      await this.run(input, path.join(tmp, '%d.jpg'), file.size, signal);
      const made = (await fsp.readdir(tmp)).filter((n) => /^\d+\.jpg$/.test(n));
      if (!made.length) throw new Error('FFmpeg made no pictures');
      const size = jpegSize(await fsp.readFile(path.join(tmp, '0.jpg')));
      if (!size) throw new Error('FFmpeg made no readable picture');
      const perSheet = THUMB_COLUMNS * THUMB_ROWS;
      const sheets = made.length;
      // FFmpeg places a picture at 0 s, 10 s, … before the end; the rest of the last sheet is empty.
      const expected = file.durationSec && file.durationSec > 0 ? Math.floor(file.durationSec / THUMB_INTERVAL_SEC) : sheets * perSheet;
      const index: ThumbnailIndex = {
        interval: THUMB_INTERVAL_SEC,
        width: Math.round(size.width / THUMB_COLUMNS),
        height: Math.round(size.height / THUMB_ROWS),
        columns: THUMB_COLUMNS,
        rows: THUMB_ROWS,
        count: Math.max((sheets - 1) * perSheet + 1, Math.min(sheets * perSheet, expected)),
        sheets,
      };
      await fsp.writeFile(path.join(tmp, 'index.json'), JSON.stringify(index));
      // The old version (a changed file) goes; the new one takes its place in one step.
      const target = this.folder(fileId, version);
      await fsp.rm(path.join(this.dir, String(fileId)), { recursive: true, force: true });
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.rename(tmp, target);
      return index;
    } finally {
      await fsp.rm(tmp, { recursive: true, force: true });
    }
  }

  private run(input: string, out: string, sizeBytes: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new ThumbnailsStopped());
      let stopped = false;
      let err = '';
      const child: ChildProcess = spawn(this.ffmpegPath, thumbnailArgs(input, out), { stdio: ['ignore', 'ignore', 'pipe'] });
      // Background work: the lowest priority, so viewers and the server itself always come first.
      if (child.pid) {
        try {
          os.setPriority(child.pid, 19);
        } catch {
          /* best effort */
        }
      }
      const onAbort = () => {
        stopped = true;
        child.kill('SIGKILL');
      };
      signal?.addEventListener('abort', onAbort);
      const timer = setTimeout(() => child.kill('SIGKILL'), Math.max(MIN_TIMEOUT_MS, (sizeBytes / MIN_BYTES_PER_SEC) * 1000));
      timer.unref?.();
      child.stderr!.on('data', (c: Buffer) => {
        if (err.length < 4000) err += c.toString();
      });
      const finish = (e: Error | null) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (stopped) reject(new ThumbnailsStopped());
        else if (e) reject(e);
        else resolve();
      };
      child.on('error', (e) => finish(e));
      child.on('close', (code) => finish(code === 0 ? null : new Error(err.trim() || `FFmpeg exited with ${code}`)));
    });
  }

  /** Removes the pictures of files that are no longer in the library, and of older versions. */
  async prune(current: Map<number, string>): Promise<number> {
    let removed = 0;
    let names: string[];
    try {
      names = await fsp.readdir(this.dir);
    } catch {
      return 0;
    }
    for (const name of names) {
      const full = path.join(this.dir, name);
      // Left behind by a run that was cut off (a restart while it made pictures).
      if (name.endsWith('.tmp') && name.includes(`.${process.pid}.`) === false) {
        await fsp.rm(full, { recursive: true, force: true });
        continue;
      }
      if (!/^\d+$/.test(name)) continue;
      const version = current.get(Number(name));
      if (!version) {
        await fsp.rm(full, { recursive: true, force: true });
        removed++;
        continue;
      }
      for (const v of await fsp.readdir(full).catch(() => [] as string[])) {
        if (v !== version) await fsp.rm(path.join(full, v), { recursive: true, force: true });
      }
    }
    return removed;
  }
}

export type ThumbnailWait = 'off' | 'playback' | 'scan' | 'window' | 'quiet' | 'other';

export interface ThumbnailHooks {
  enabled: () => boolean;
  busy: () => 'playback' | 'scan' | null;
  /** Another background read of a whole file runs (subtitles, keyframes): one at a time. */
  otherWork?: () => boolean;
  inWindow: () => boolean;
  outsideWindow: () => boolean;
  quietMs?: number;
  retryMs?: number;
  checkMs?: number;
  now?: () => number;
}

export interface ThumbnailStatus {
  enabled: boolean;
  /** Files whose preview pictures are not made yet. */
  pending: number;
  running: boolean;
  waitingFor: ThumbnailWait | null;
}

interface Job {
  fileId: number;
  size: number;
  mtimeMs: number;
  durationSec: number | null;
  path: string;
  root: string;
}

type Step = 'done' | 'stopped' | 'failed' | 'empty' | ThumbnailWait;

/**
 * Makes the preview pictures of the seek bar ahead of time, like the subtitles (SubtitlePrefetcher):
 * one file at a time at the lowest priority, newest files first (a file someone opened to play goes
 * first), in the maintenance window whenever nobody watches, outside it (when allowed) only once the
 * server has been quiet for a while. When someone starts watching the file being read is stopped
 * (nothing is kept half) and made again later.
 */
export class ThumbnailMaker<S extends Pick<ThumbnailStore, 'ready' | 'make' | 'prune'> = ThumbnailStore> {
  private failed = new Set<string>();
  private wanted: number[] = [];
  private lastBusyAt: number;
  private running = false;
  private waitingFor: ThumbnailWait | null = null;
  private loop: Promise<void> | null = null;
  private stopped = false;
  private wake: (() => void) | null = null;
  private stopCurrent: (() => void) | null = null;

  constructor(
    private readonly db: DB,
    readonly store: S,
    private readonly hooks: ThumbnailHooks,
  ) {
    this.lastBusyAt = this.now();
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  start(): void {
    this.stopped = false;
    this.loop ??= this.run();
  }

  poke(): void {
    this.wake?.();
  }

  stop(): void {
    this.stopped = true;
    this.stopCurrent?.();
    this.wake?.();
  }

  get busy(): boolean {
    return this.running;
  }

  /** Someone opened this file to play: its pictures come first. */
  prioritize(fileId: number): void {
    this.wanted = [fileId, ...this.wanted.filter((id) => id !== fileId)].slice(0, 50);
  }

  status(): ThumbnailStatus {
    return { enabled: this.hooks.enabled(), pending: this.pending().length, running: this.running, waitingFor: this.running ? null : this.waitingFor };
  }

  /** Removes the pictures of files that left the library (or changed). */
  async prune(): Promise<number> {
    const current = new Map(this.db.select({ id: mediaFiles.id, size: mediaFiles.size, mtimeMs: mediaFiles.mtimeMs }).from(mediaFiles).all().map((r) => [r.id, thumbnailVersion(r)] as const));
    return this.store.prune(current);
  }

  private async run(): Promise<void> {
    while (!this.stopped) {
      const step = await this.step();
      const retry = this.hooks.retryMs ?? RETRY_MS;
      if (step === 'empty' || step === 'off') {
        await this.prune().catch((err: unknown) => log.warn(`Could not clean up preview pictures: ${(err as Error).message}`));
        await this.sleep(retry * 30);
      } else if (step !== 'done' && step !== 'failed') await this.sleep(retry);
    }
    this.loop = null;
  }

  private pending(): Job[] {
    const rows = this.db
      .select({ id: mediaFiles.id, path: mediaFiles.path, size: mediaFiles.size, mtimeMs: mediaFiles.mtimeMs, videoCodec: mediaFiles.videoCodec, durationSec: mediaFiles.durationSec, root: libraries.path })
      .from(mediaFiles)
      .innerJoin(libraries, eq(mediaFiles.libraryId, libraries.id))
      .orderBy(desc(mediaFiles.addedAt), desc(mediaFiles.id))
      .all();
    const jobs = rows
      .filter((r) => r.videoCodec && r.durationSec && r.durationSec > 0 && !this.failed.has(`${r.id}-${thumbnailVersion(r)}`) && !this.store.ready(r.id, r))
      .map((r) => ({ fileId: r.id, size: r.size, mtimeMs: r.mtimeMs, durationSec: r.durationSec, path: r.path, root: r.root }));
    const rank = (id: number) => {
      const i = this.wanted.indexOf(id);
      return i < 0 ? Infinity : i;
    };
    // Stable: the wanted ones first (most recent first), the rest stays newest first.
    return jobs.map((j, i) => ({ j, i })).sort((a, b) => rank(a.j.fileId) - rank(b.j.fileId) || a.i - b.i).map((x) => x.j);
  }

  private blocked(): ThumbnailWait | null {
    if (!this.hooks.enabled()) return 'off';
    const busy = this.hooks.busy();
    if (busy) {
      this.lastBusyAt = this.now();
      return busy;
    }
    if (!this.hooks.inWindow()) {
      if (!this.hooks.outsideWindow()) return 'window';
      if (this.now() - this.lastBusyAt < (this.hooks.quietMs ?? QUIET_MS)) return 'quiet';
    }
    return null;
  }

  /** One round: makes the pictures of the next file, or says why not. */
  async step(): Promise<Step> {
    const wait = this.blocked() ?? (this.hooks.otherWork?.() ? 'other' : null);
    this.waitingFor = wait;
    if (wait) return wait;
    const job = this.pending()[0];
    if (!job) return 'empty';
    const version = `${job.fileId}-${thumbnailVersion(job)}`;
    const abs = resolveMediaPath(job.root, job.path);
    if (!abs) {
      this.failed.add(version);
      return 'failed';
    }
    const controller = new AbortController();
    this.stopCurrent = () => controller.abort();
    const check = setInterval(() => {
      if (this.blocked()) controller.abort();
    }, this.hooks.checkMs ?? CHECK_MS);
    check.unref?.();
    this.running = true;
    try {
      await this.store.make(job.fileId, job, abs, controller.signal);
      this.wanted = this.wanted.filter((id) => id !== job.fileId);
      return 'done';
    } catch (err) {
      if (err instanceof ThumbnailsStopped) return 'stopped';
      this.failed.add(version);
      log.warn(`Could not make the preview pictures of ${job.path}: ${(err as Error).message}`);
      return 'failed';
    } finally {
      clearInterval(check);
      this.running = false;
      this.stopCurrent = null;
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      timer.unref?.();
      this.wake = done;
    });
  }
}
