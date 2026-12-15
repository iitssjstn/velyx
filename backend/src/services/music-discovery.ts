import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { musicArtists, musicDiscoveries, musicFavorites, musicPlays, musicTracks } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import type { LidarrAlbum, LidarrService, LidarrState } from './lidarr.js';
import type { ListenBrainzService } from './listenbrainz.js';
import type { SettingsService } from './settings.js';

const log = createLogger('music-discovery');

export type DiscoveryRow = typeof musicDiscoveries.$inferSelect;

/** How often the server looks for new artists. */
export const DISCOVERY_EVERY_MS = 6 * 3_600_000;
/** Listening counted for the seeds: the last 60 days. */
const SEED_WINDOW_MS = 60 * 86_400_000;
const WEEK_MS = 7 * 86_400_000;
/** Artists the suggestions start from: most played, then favourites (then any, for a new library). */
const SEEDS_PLAYED = 8;
const SEEDS_FAVORITE = 4;
const SEEDS_ANY = 6;
/** New artists found per round, and suggestions open at the same time at most. */
const NEW_PER_ROUND = 5;
const MAX_OPEN = 20;

/** The album Lidarr is asked for: the artist's newest studio album, else the newest of anything. */
export function pickAlbum(albums: LidarrAlbum[], artistMbid: string): LidarrAlbum | null {
  const own = albums.filter((a) => a.artistMbid === artistMbid.toLowerCase());
  if (!own.length) return null;
  const byYear = (a: LidarrAlbum, b: LidarrAlbum) => (b.year ?? 0) - (a.year ?? 0);
  const studio = own.filter((a) => (a.type ?? '').toLowerCase() === 'album').sort(byYear);
  return studio[0] ?? [...own].sort(byYear)[0]!;
}

export interface DiscoveryView extends DiscoveryRow {
  /** For sent albums: where they stand in Lidarr now. */
  lidarr: LidarrState | null;
}

/**
 * Library growth (optional, set up by the administrator): from what is listened to here, ListenBrainz's
 * similar artists that are not on the server yet; one album of each is suggested to the administrators,
 * or sent to Lidarr straight away up to a limit per week.
 */
export class MusicDiscovery {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<number> | null = null;

  constructor(
    private readonly deps: {
      db: DB;
      settings: SettingsService;
      listenbrainz: ListenBrainzService;
      lidarr: LidarrService;
      now?: () => number;
      random?: () => number;
    },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  start(everyMs = DISCOVERY_EVERY_MS): void {
    if (this.timer) return;
    const tick = () => void this.run().catch((err) => log.warn(`Music discovery: ${(err as Error).message}`));
    this.timer = setInterval(tick, everyMs);
    this.timer.unref?.();
    const first = setTimeout(tick, 5 * 60_000);
    first.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Whether discovering is on and can work (ListenBrainz on, Lidarr set up). */
  active(): boolean {
    const lb = this.deps.settings.get().listenbrainz;
    return lb.enabled && lb.discover !== 'off' && this.deps.lidarr.ready();
  }

  /** Albums sent to Lidarr in the last 7 days (also by hand). */
  sentThisWeek(): number {
    const since = this.now() - WEEK_MS;
    return this.deps.db.select({ id: musicDiscoveries.id }).from(musicDiscoveries).where(and(eq(musicDiscoveries.state, 'sent'), gte(musicDiscoveries.sentAt, since))).all().length;
  }

  /** The suggestions and what was sent (newest first), with Lidarr's state for what was sent. */
  async list(): Promise<DiscoveryView[]> {
    const rows = this.deps.db
      .select()
      .from(musicDiscoveries)
      .where(inArray(musicDiscoveries.state, ['suggested', 'sent', 'failed']))
      .orderBy(desc(musicDiscoveries.updatedAt))
      .limit(200)
      .all();
    const sent = rows.filter((r) => r.state === 'sent' && r.albumMbid).map((r) => r.albumMbid!);
    const states: Map<string, LidarrState> = sent.length && this.deps.lidarr.configured() ? await this.deps.lidarr.states(sent).catch(() => new Map()) : new Map();
    return rows.map((r) => ({ ...r, lidarr: r.albumMbid ? (states.get(r.albumMbid) ?? null) : null }));
  }

  /** An administrator sends a suggestion (or a failed one again) to Lidarr; this does not count against… nothing: it counts in the week. */
  async send(id: number): Promise<DiscoveryRow> {
    const row = this.get(id);
    if (row.state !== 'suggested' && row.state !== 'failed') throw new HttpError(409, 'This was handled already.');
    if (!row.albumMbid) throw new HttpError(409, 'Lidarr knows no album of this artist.');
    if (!this.deps.lidarr.ready()) throw new HttpError(409, 'Set up Lidarr first.');
    return this.push(row);
  }

  dismiss(id: number): DiscoveryRow {
    const row = this.get(id);
    if (row.state === 'sent') throw new HttpError(409, 'This was sent to Lidarr already.');
    return this.set(id, { state: 'dismissed', error: null });
  }

  /** One round: find new artists, then (in automatic mode) send up to the week's limit. Returns how many are new. */
  run(): Promise<number> {
    if (!this.running) {
      this.running = this.round().finally(() => (this.running = null));
    }
    return this.running;
  }

  private async round(): Promise<number> {
    if (!this.active()) return 0;
    const found = await this.discover();
    const lb = this.deps.settings.get().listenbrainz;
    if (lb.discover === 'auto') await this.sendSome(lb.perWeek);
    return found;
  }

  private async discover(): Promise<number> {
    const { db } = this.deps;
    const open = db.select({ id: musicDiscoveries.id }).from(musicDiscoveries).where(eq(musicDiscoveries.state, 'suggested')).all().length;
    if (open >= MAX_OPEN) return 0;
    const seeds = this.seeds();
    if (!seeds.length) return 0;
    const here = new Set(
      db
        .select({ mbid: musicArtists.mbid })
        .from(musicArtists)
        .where(isNotNull(musicArtists.mbid))
        .all()
        .map((r) => r.mbid!.toLowerCase()),
    );
    const known = new Set(db.select({ mbid: musicDiscoveries.artistMbid }).from(musicDiscoveries).all().map((r) => r.mbid));
    const inLidarr = await this.deps.lidarr.artistMbids().catch(() => new Set<string>());
    const scores = new Map<string, { name: string; score: number; because: Set<string> }>();
    for (const seed of seeds) {
      const list = await this.deps.listenbrainz.similar(seed.mbid);
      const top = list[0]?.score || 1;
      for (const s of list) {
        if (here.has(s.mbid) || known.has(s.mbid) || inLidarr.has(s.mbid)) continue;
        const entry = scores.get(s.mbid) ?? { name: s.name, score: 0, because: new Set<string>() };
        entry.score += (s.score / top) * seed.weight;
        entry.because.add(seed.name);
        scores.set(s.mbid, entry);
      }
    }
    const best = [...scores.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, Math.min(NEW_PER_ROUND, MAX_OPEN - open));
    let added = 0;
    for (const [mbid, entry] of best) {
      let album: LidarrAlbum | null = null;
      try {
        album = pickAlbum(await this.deps.lidarr.search(entry.name), mbid);
      } catch (err) {
        log.warn(`Lidarr search for ${entry.name}: ${(err as Error).message}`);
        break;
      }
      const at = this.now();
      db.insert(musicDiscoveries)
        .values({
          artistMbid: mbid,
          artist: entry.name.slice(0, 300),
          because: [...entry.because].slice(0, 3).join(', ').slice(0, 300),
          score: Math.round(entry.score * 1000) / 1000,
          albumMbid: album?.mbid ?? null,
          title: album?.title ?? null,
          year: album?.year ?? null,
          cover: album?.cover ?? null,
          state: album ? 'suggested' : 'none',
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing()
        .run();
      if (album) added += 1;
    }
    if (added) log.info(`Found ${added} new artist(s) to suggest.`);
    return added;
  }

  /** The artists here that the suggestions start from, with a weight. */
  private seeds(): { mbid: string; name: string; weight: number }[] {
    const { db } = this.deps;
    const out = new Map<string, { mbid: string; name: string; weight: number }>();
    const since = this.now() - SEED_WINDOW_MS;
    const played = db
      .select({ mbid: musicArtists.mbid, name: musicArtists.name, plays: sql<number>`sum(${musicPlays.count})` })
      .from(musicPlays)
      .innerJoin(musicTracks, eq(musicTracks.id, musicPlays.trackId))
      .innerJoin(musicArtists, eq(musicArtists.id, musicTracks.artistId))
      .where(and(isNotNull(musicArtists.mbid), gte(musicPlays.playedAt, since)))
      .groupBy(musicArtists.mbid)
      .orderBy(desc(sql`sum(${musicPlays.count})`))
      .limit(SEEDS_PLAYED)
      .all();
    for (const p of played) out.set(p.mbid!.toLowerCase(), { mbid: p.mbid!.toLowerCase(), name: p.name, weight: 1 });
    const favs = db
      .select({ mbid: musicArtists.mbid, name: musicArtists.name })
      .from(musicFavorites)
      .innerJoin(musicArtists, eq(musicArtists.id, musicFavorites.itemId))
      .where(and(eq(musicFavorites.kind, 'artist'), isNotNull(musicArtists.mbid)))
      .orderBy(desc(musicFavorites.createdAt))
      .limit(SEEDS_FAVORITE * 3)
      .all();
    let favCount = 0;
    for (const f of favs) {
      const id = f.mbid!.toLowerCase();
      if (out.has(id)) continue;
      out.set(id, { mbid: id, name: f.name, weight: 0.8 });
      if (++favCount >= SEEDS_FAVORITE) break;
    }
    if (out.size < 3) {
      const any = db.select({ mbid: musicArtists.mbid, name: musicArtists.name }).from(musicArtists).where(isNotNull(musicArtists.mbid)).all();
      const random = this.deps.random ?? Math.random;
      for (let i = any.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [any[i], any[j]] = [any[j]!, any[i]!];
      }
      for (const a of any.slice(0, SEEDS_ANY)) {
        const id = a.mbid!.toLowerCase();
        if (!out.has(id)) out.set(id, { mbid: id, name: a.name, weight: 0.5 });
      }
    }
    return [...out.values()];
  }

  private async sendSome(perWeek: number): Promise<void> {
    let room = perWeek - this.sentThisWeek();
    if (room <= 0) return;
    const rows = this.deps.db
      .select()
      .from(musicDiscoveries)
      .where(and(eq(musicDiscoveries.state, 'suggested'), isNotNull(musicDiscoveries.albumMbid)))
      .orderBy(desc(musicDiscoveries.score))
      .limit(room)
      .all();
    for (const row of rows) {
      if (room-- <= 0) break;
      await this.push(row);
    }
  }

  private async push(row: DiscoveryRow): Promise<DiscoveryRow> {
    try {
      await this.deps.lidarr.add(row.albumMbid!);
      return this.set(row.id, { state: 'sent', error: null, sentAt: this.now() });
    } catch (err) {
      log.warn(`Lidarr did not take ${row.artist} - ${row.title}: ${(err as Error).message}`);
      return this.set(row.id, { state: 'failed', error: (err as Error).message.slice(0, 300) });
    }
  }

  private get(id: number): DiscoveryRow {
    const row = this.deps.db.select().from(musicDiscoveries).where(eq(musicDiscoveries.id, id)).get();
    if (!row) throw new HttpError(404, 'Not found.');
    return row;
  }

  private set(id: number, patch: Partial<DiscoveryRow>): DiscoveryRow {
    return this.deps.db
      .update(musicDiscoveries)
      .set({ ...patch, updatedAt: this.now() })
      .where(eq(musicDiscoveries.id, id))
      .returning()
      .get()!;
  }
}
