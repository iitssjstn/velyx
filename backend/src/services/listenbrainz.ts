import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { musicSimilarArtists, musicSimilarChecked } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import { APP_VERSION } from '../version.js';
import type { SettingsService } from './settings.js';
import type { FetchLike } from './tmdb.js';

const log = createLogger('listenbrainz');

/** ListenBrainz's data sets, where the similar artists are (the same data its artist pages show). */
export const LISTENBRAINZ_LABS_URL = 'https://labs.api.listenbrainz.org';
/** The data set ListenBrainz's own artist pages use for "similar artists". */
export const SIMILAR_ALGORITHM = 'session_based_days_7500_session_300_contribution_3_threshold_10_limit_100_filter_True_skip_30';
/** An artist is asked about again after this long (the data changes slowly). */
export const SIMILAR_FRESH_MS = 30 * 86_400_000;
/** Kept per artist: the most alike ones. */
const KEEP = 40;
const TIMEOUT_MS = 15_000;
/** At most one question a second: ListenBrainz is run by volunteers. */
const GAP_MS = 1100;
/** Radiohead: an artist ListenBrainz surely knows, to check the connection. */
const TEST_ARTIST = 'a74b1b7f-71a5-4011-9441-d0b5e4122711';

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const rowSchema = z
  .object({
    artist_mbid: z.string().max(80).nullable().optional(),
    name: z.string().max(500).nullable().optional(),
    score: z.number().nullable().optional(),
  })
  .passthrough();

export interface SimilarArtist {
  mbid: string;
  name: string;
  score: number;
}

/**
 * The similar artists in an answer of the data set: a list of rows, or (older form) a list of groups with
 * their rows under `data`. Rows without an id or name are left out; the artist itself too.
 */
export function similarFrom(data: unknown, self: string): SimilarArtist[] {
  const rows: unknown[] = [];
  for (const item of Array.isArray(data) ? data : []) {
    if (item && typeof item === 'object' && Array.isArray((item as { data?: unknown }).data)) rows.push(...(item as { data: unknown[] }).data);
    else rows.push(item);
  }
  const out = new Map<string, SimilarArtist>();
  for (const raw of rows) {
    const parsed = rowSchema.safeParse(raw);
    if (!parsed.success) continue;
    const mbid = parsed.data.artist_mbid?.toLowerCase();
    const name = parsed.data.name?.trim();
    if (!mbid || !MBID.test(mbid) || !name || mbid === self.toLowerCase() || out.has(mbid)) continue;
    out.set(mbid, { mbid, name, score: Math.max(0, Math.round(parsed.data.score ?? 0)) });
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, KEEP);
}

/**
 * ListenBrainz (optional, turned on by the administrator): which artists are like an artist, from what
 * people listen to together. This server asks ListenBrainz itself, at most once a second; nothing goes
 * through vidalune.com. Answers are kept a month.
 */
export class ListenBrainzService {
  private chain: Promise<unknown> = Promise.resolve();
  private lastCall = 0;
  private lastError: string | null = null;

  constructor(
    private readonly deps: {
      db: DB;
      settings: SettingsService;
      fetchImpl?: FetchLike;
      now?: () => number;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  enabled(): boolean {
    return this.deps.settings.get().listenbrainz.enabled;
  }

  error(): string | null {
    return this.lastError;
  }

  /** How many artists ListenBrainz was asked about (within the month), and how many similar artists that gave. */
  status(): { artists: number; similar: number } {
    const { db } = this.deps;
    return {
      artists: db.select({ id: musicSimilarChecked.artistMbid }).from(musicSimilarChecked).all().length,
      similar: db.select({ id: musicSimilarArtists.similarMbid }).from(musicSimilarArtists).all().length,
    };
  }

  /** A check before turning it on: one question about an artist it surely knows. */
  async test(): Promise<void> {
    const list = similarFrom(await this.ask(TEST_ARTIST), TEST_ARTIST);
    if (!list.length) throw new HttpError(502, 'ListenBrainz answered without similar artists. Try again later.');
  }

  /** What is kept for these artists (no question to ListenBrainz): artist → its similar artists. */
  kept(mbids: string[]): Map<string, SimilarArtist[]> {
    const out = new Map<string, SimilarArtist[]>();
    const ids = [...new Set(mbids.map((m) => m.toLowerCase()))];
    if (!ids.length) return out;
    const rows = this.deps.db.select().from(musicSimilarArtists).where(inArray(musicSimilarArtists.artistMbid, ids)).all();
    for (const row of rows) {
      const list = out.get(row.artistMbid) ?? [];
      list.push({ mbid: row.similarMbid, name: row.name, score: row.score });
      out.set(row.artistMbid, list);
    }
    for (const list of out.values()) list.sort((a, b) => b.score - a.score);
    return out;
  }

  /** Whether the artist was asked about within the month. */
  fresh(mbid: string): boolean {
    const row = this.deps.db.select().from(musicSimilarChecked).where(eq(musicSimilarChecked.artistMbid, mbid.toLowerCase())).get();
    return Boolean(row && this.now() - row.checkedAt < SIMILAR_FRESH_MS);
  }

  /**
   * The artists like this one: what is kept when it is fresh, else ListenBrainz is asked (one question at
   * a time) and the answer kept. Off: what is kept, nothing asked.
   */
  async similar(mbid: string): Promise<SimilarArtist[]> {
    const id = mbid.toLowerCase();
    if (!MBID.test(id)) return [];
    if (!this.enabled() || this.fresh(id)) return this.kept([id]).get(id) ?? [];
    const run = this.chain.then(async () => {
      if (this.fresh(id)) return this.kept([id]).get(id) ?? [];
      const list = similarFrom(await this.ask(id), id);
      const { db } = this.deps;
      db.transaction((tx) => {
        tx.delete(musicSimilarArtists).where(eq(musicSimilarArtists.artistMbid, id)).run();
        for (const a of list) tx.insert(musicSimilarArtists).values({ artistMbid: id, similarMbid: a.mbid, name: a.name, score: a.score }).run();
        tx.insert(musicSimilarChecked).values({ artistMbid: id, checkedAt: this.now() }).onConflictDoUpdate({ target: musicSimilarChecked.artistMbid, set: { checkedAt: this.now() } }).run();
      });
      this.lastError = null;
      return list;
    });
    this.chain = run.catch(() => undefined);
    try {
      return await run;
    } catch (err) {
      this.lastError = (err as Error).message;
      log.warn(`ListenBrainz: ${(err as Error).message}`);
      return this.kept([id]).get(id) ?? [];
    }
  }

  private async ask(mbid: string): Promise<unknown> {
    const wait = this.lastCall + GAP_MS - this.now();
    if (wait > 0) await (this.deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(wait);
    this.lastCall = this.now();
    const url = new URL('/similar-artists/json', LISTENBRAINZ_LABS_URL);
    url.searchParams.set('artist_mbids', mbid);
    url.searchParams.set('algorithm', SIMILAR_ALGORITHM);
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), { headers: { 'User-Agent': `Vidalune/${APP_VERSION}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? 'ListenBrainz did not answer in time. Try again later.' : 'Could not reach ListenBrainz.');
    }
    if (response.status === 429 || response.status === 503) throw new HttpError(502, 'ListenBrainz is busy. It tries again later.');
    if (!response.ok) throw new HttpError(502, `ListenBrainz returned an error (${response.status}).`);
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'ListenBrainz returned an invalid response.');
    }
  }
}
