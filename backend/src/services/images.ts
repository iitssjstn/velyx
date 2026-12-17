import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createLogger } from '../logger.js';
import { readCapped } from './read-capped.js';
import type { FetchLike } from './tmdb.js';

const log = createLogger('images');

export const IMAGE_SIZES = new Set(['w92', 'w154', 'w185', 'w300', 'w342', 'w500', 'w780', 'w1280', 'original']);
/** TMDB's largest originals are a few MB; anything far above that is not artwork. */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const FILE_RE = /^[A-Za-z0-9_-]{1,128}\.(jpg|jpeg|png|webp|svg)$/;

/** New pictures an account may make this server download per hour (pictures already here do not count). */
export const IMAGE_DOWNLOADS_PER_HOUR = 3000;

/** A count per key that starts over every hour. */
export class HourlyQuota {
  private windows = new Map<number, { start: number; used: number }>();

  constructor(
    private readonly limit: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Uses one of the key's allowance; false when it has none left this hour. */
  take(key: number): boolean {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || now - w.start >= 60 * 60_000) {
      if (this.windows.size > 10_000) this.windows.clear();
      w = { start: now, used: 0 };
      this.windows.set(key, w);
    }
    if (w.used >= this.limit) return false;
    w.used += 1;
    return true;
  }
}

export function isValidImageRequest(size: string, file: string): boolean {
  return IMAGE_SIZES.has(size) && FILE_RE.test(file);
}

/**
 * Local artwork cache in front of TMDB's image CDN. Artwork is stored under
 * DATA_DIR/cache/images/<size>/<file> and served from disk from then on, so the
 * library keeps working when TMDB is unavailable.
 */
export class ImageCache {
  private inflight = new Map<string, Promise<string | null>>();

  constructor(
    private readonly dir: string,
    private readonly fetchImpl: FetchLike = (i, init) => fetch(i, init),
  ) {}

  localPath(size: string, file: string): string {
    return path.join(this.dir, size, file);
  }

  /** Returns the local file path, downloading it first when needed. Returns null when unavailable. */
  async get(size: string, tmdbPath: string | null | undefined): Promise<string | null> {
    if (!tmdbPath) return null;
    const file = tmdbPath.replace(/^\//, '');
    if (!isValidImageRequest(size, file)) return null;
    const target = this.localPath(size, file);
    if (fs.existsSync(target)) return target;
    const key = `${size}/${file}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const p = this.download(size, file, target).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async download(size: string, file: string, target: string): Promise<string | null> {
    try {
      const res = await this.fetchImpl(`https://image.tmdb.org/t/p/${size}/${file}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        log.warn(`Artwork ${size}/${file} unavailable (HTTP ${res.status})`);
        return null;
      }
      const buf = await readCapped(res, MAX_IMAGE_BYTES);
      if (!buf) {
        log.warn(`Artwork ${size}/${file} is larger than ${MAX_IMAGE_BYTES} bytes; not kept`);
        return null;
      }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const tmp = `${target}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, target);
      return target;
    } catch (err) {
      log.warn(`Could not download artwork ${size}/${file}`, err);
      return null;
    }
  }

  /** Pre-fetches artwork without failing the caller. */
  async prefetch(items: Array<[string, string | null | undefined]>): Promise<void> {
    for (const [size, p] of items) {
      if (p) await this.get(size, p);
    }
  }

  async sizeOnDisk(): Promise<number> {
    let total = 0;
    const walk = async (d: string) => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else total += (await fsp.stat(p)).size;
      }
    };
    await walk(this.dir);
    return total;
  }
}
