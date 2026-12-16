import { and, eq, inArray } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { musicAlbums, musicRequests } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { LIDARR_UNKNOWN, type LidarrService } from './lidarr.js';

const log = createLogger('music-requests');
/** A request Lidarr did not know yet is sent again after this long. */
const RETRY_UNKNOWN_MS = 6 * 3_600_000;

export type MusicRequestRow = typeof musicRequests.$inferSelect;

/**
 * Albums viewers asked for: approved ones go to Lidarr; once the album is in a music library here (by its
 * MusicBrainz id, which Lidarr writes in the tags), or Lidarr has all its tracks, it counts as available.
 */
export class MusicRequestDesk {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly deps: { db: DB; lidarr: LidarrService; now?: () => number }) {}

  start(everyMs = 15 * 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sweep().catch((err) => log.warn(`Music requests: ${(err as Error).message}`)), everyMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Sends an approved request to Lidarr; a refusal is kept on the request so an administrator can try again. */
  async send(row: MusicRequestRow): Promise<MusicRequestRow> {
    try {
      await this.deps.lidarr.add(row.mbid);
      return this.set(row.id, { state: 'approved', error: null });
    } catch (err) {
      log.warn(`Lidarr did not take ${row.artist} - ${row.title}: ${(err as Error).message}`);
      return this.set(row.id, { state: 'failed', error: (err as Error).message.slice(0, 300) });
    }
  }

  /** Albums with these MusicBrainz ids that are in a music library here. */
  here(mbids: string[]): Set<string> {
    if (!mbids.length) return new Set();
    return new Set(
      this.deps.db
        .select({ mbid: musicAlbums.mbid })
        .from(musicAlbums)
        .where(inArray(musicAlbums.mbid, mbids))
        .all()
        .map((r) => r.mbid!),
    );
  }

  /** Approved requests that are here now become available; one Lidarr did not know yet is sent again. */
  async sweep(): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    const retry = this.deps.db
      .select()
      .from(musicRequests)
      .where(and(eq(musicRequests.state, 'failed'), eq(musicRequests.error, LIDARR_UNKNOWN)))
      .all()
      .filter((r) => r.updatedAt < now - RETRY_UNKNOWN_MS);
    for (const row of retry) {
      if (this.here([row.mbid]).size) this.set(row.id, { state: 'available', error: null });
      else await this.send(row);
    }
    const rows = this.deps.db.select().from(musicRequests).where(eq(musicRequests.state, 'approved')).all();
    if (!rows.length) return;
    const local = this.here(rows.map((r) => r.mbid));
    const states = this.deps.lidarr.configured() ? await this.deps.lidarr.states(rows.map((r) => r.mbid)).catch(() => new Map()) : new Map();
    for (const row of rows) {
      if (local.has(row.mbid) || states.get(row.mbid)?.state === 'available') this.set(row.id, { state: 'available' });
    }
  }

  set(id: number, patch: Partial<Pick<MusicRequestRow, 'state' | 'error' | 'declineReason'>>): MusicRequestRow {
    return this.deps.db
      .update(musicRequests)
      .set({ ...patch, updatedAt: (this.deps.now ?? Date.now)() })
      .where(and(eq(musicRequests.id, id)))
      .returning()
      .get()!;
  }
}
