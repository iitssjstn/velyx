import fs from 'node:fs';
import path from 'node:path';
import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from '../db/client.js';
import { musicAlbums, musicArtists } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { createLogger } from '../logger.js';
import { APP_VERSION } from '../version.js';
import { musicKey } from './music-tags.js';
import { MUSICBRAINZ_URL, type SettingsService } from './settings.js';
import { readCapped } from './read-capped.js';
import type { FetchLike } from './tmdb.js';

const log = createLogger('musicbrainz');

/** The Cover Art Archive, where MusicBrainz keeps its covers (the only picture address the server fetches). */
export const COVER_ART_URL = 'https://coverartarchive.org';
const TIMEOUT_MS = 15_000;
/** MusicBrainz allows one request per second from one server; a little more to be safe. */
const PUBLIC_GAP_MS = 1100;
/** An album MusicBrainz did not know is asked about again after this long (it may be added there). */
const RETRY_UNKNOWN_MS = 30 * 86_400_000;
/** Albums looked at in one round (a round runs every ten minutes while there is work). */
const PER_ROUND = 60;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
/** How sure a search must be (MusicBrainz scores 0 to 100). */
const MIN_SCORE = 90;

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const creditSchema = z.array(z.object({ artist: z.object({ id: z.string().max(80), name: z.string().max(500) }).passthrough() }).passthrough()).max(50);
const genreSchema = z.array(z.object({ name: z.string().max(100), count: z.number().optional() }).passthrough()).max(200);
const groupSchema = z
  .object({
    id: z.string().max(80),
    title: z.string().max(500),
    score: z.number().optional(),
    'first-release-date': z.string().max(20).optional(),
    'artist-credit': creditSchema.optional(),
    genres: genreSchema.optional(),
    'primary-type': z.string().max(80).nullable().optional(),
  })
  .passthrough();
const searchSchema = z.object({ 'release-groups': z.array(groupSchema).max(100) }).passthrough();
type Group = z.infer<typeof groupSchema>;

export interface MusicBrainzStatus {
  enabled: boolean;
  albums: number;
  /** Albums MusicBrainz knows (with an id), and how many it was not asked about yet. */
  matched: number;
  waiting: number;
  covers: number;
  running: boolean;
  lastError: string | null;
}

/** A Lucene phrase for MusicBrainz's search, with its special characters taken literally. */
export function phrase(text: string): string {
  return `"${text.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

/** An album found on MusicBrainz, as a viewer sees it when searching (the same shape as Lidarr's). */
export interface MusicBrainzAlbum {
  mbid: string;
  artistMbid: string;
  title: string;
  artist: string;
  year: number | null;
  type: string | null;
  cover: string | null;
}

/** How long a search answer is used again (MusicBrainz allows one request a second for the whole server). */
const SEARCH_FRESH_MS = 10 * 60_000;
const SEARCH_KEEP = 200;

/** Free text for MusicBrainz's search: Lucene's special characters taken literally. */
export function literal(text: string): string {
  return text.replace(/[+\-!(){}[\]^"~*?:\\/]|&&|\|\|/g, (c) => c.split('').map((x) => `\\${x}`).join(''));
}

/** A release group from a search as an album a viewer can ask for; null when it lacks an artist id. */
export function groupView(group: Group): MusicBrainzAlbum | null {
  const credit = group['artist-credit']?.[0]?.artist;
  if (!MBID.test(group.id) || !credit || !MBID.test(credit.id)) return null;
  const id = group.id.toLowerCase();
  const names = (group['artist-credit'] ?? []).map((c) => c.artist.name);
  return {
    mbid: id,
    artistMbid: credit.id.toLowerCase(),
    title: group.title,
    artist: names.length > 1 ? names.join(', ') : credit.name,
    year: yearOf(group['first-release-date']),
    type: group['primary-type'] ?? null,
    cover: `${COVER_ART_URL}/release-group/${id}/front-250`,
  };
}

/** The year of "2011-03-14", "2011" (null: none). */
function yearOf(date: string | undefined): number | null {
  const m = /^(\d{4})/.exec(date ?? '');
  const year = m ? Number(m[1]) : 0;
  return year > 1800 ? year : null;
}

/** The genre most people gave the album, with a capital letter ("rock", "synth-pop" → "Rock", "Synth-pop"). */
export function topGenre(genres: Array<{ name: string; count?: number }> | undefined): string | null {
  const best = [...(genres ?? [])].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0];
  return best ? best.name.charAt(0).toUpperCase() + best.name.slice(1) : null;
}

/**
 * MusicBrainz (optional, set up by the administrator): fills in the year and genre of albums whose tags
 * lack them, remembers their MusicBrainz ids, and (when asked) fetches a cover from the Cover Art Archive
 * for an album without a picture of its own. This server asks MusicBrainz itself, at most once a second,
 * with the administrator's contact address in its name: nothing goes through vidalune.com.
 */
export class MusicBrainzService {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private lastCall = 0;
  private lastError: string | null = null;
  private searches = new Map<string, { at: number; albums: MusicBrainzAlbum[] }>();

  constructor(
    private readonly deps: {
      db: DB;
      settings: SettingsService;
      /** Where fetched covers are kept. */
      coverDir: string;
      fetchImpl?: FetchLike;
      now?: () => number;
      /** Waits between two requests (tests make it instant). */
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  enabled(): boolean {
    const m = this.deps.settings.get().musicbrainz;
    return m.enabled && Boolean(m.contact);
  }

  safeConfig() {
    const m = this.deps.settings.get().musicbrainz;
    return { enabled: m.enabled, contact: m.contact, url: m.url, covers: m.covers };
  }

  start(everyMs = 10 * 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run(), everyMs);
    this.timer.unref?.();
    setTimeout(() => void this.run(), 60_000).unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status(): MusicBrainzStatus {
    const count = (where?: ReturnType<typeof and>) => this.deps.db.select({ n: sql<number>`count(*)` }).from(musicAlbums).where(where).get()!.n;
    return {
      enabled: this.enabled(),
      albums: count(),
      matched: count(sql`${musicAlbums.mbid} is not null`),
      waiting: count(isNull(musicAlbums.metadataCheckedAt)),
      covers: count(sql`${musicAlbums.fetchedCover} is not null`),
      running: this.running !== null,
      lastError: this.lastError,
    };
  }

  /** A check of the address and contact before saving: one question to MusicBrainz. */
  async test(url: string, contact: string): Promise<void> {
    await this.get(url, contact, '/ws/2/release-group?query=releasegroup%3A%22Abbey%20Road%22&limit=1&fmt=json');
  }

  /**
   * Albums (release groups) by title or artist, straight from MusicBrainz: also singles, EPs and new
   * releases Lidarr's own metadata server does not show (yet). The same term is answered from memory
   * for ten minutes, so typing does not run into MusicBrainz's limit.
   */
  async search(term: string): Promise<MusicBrainzAlbum[]> {
    if (!this.enabled()) return [];
    const key = term.trim().toLowerCase();
    const kept = this.searches.get(key);
    if (kept && kept.at > this.now() - SEARCH_FRESH_MS) return kept.albums;
    const m = this.deps.settings.get().musicbrainz;
    const text = literal(term.trim());
    const query = `releasegroup:(${text}) OR artist:(${text})`;
    const parsed = searchSchema.safeParse(await this.get(m.url, m.contact, `/ws/2/release-group?query=${encodeURIComponent(query)}&limit=40&fmt=json`));
    if (!parsed.success) throw new HttpError(502, 'MusicBrainz returned an invalid response.');
    const seen = new Set<string>();
    const albums: MusicBrainzAlbum[] = [];
    for (const group of parsed.data['release-groups']) {
      const view = groupView(group);
      if (!view || seen.has(view.mbid)) continue;
      seen.add(view.mbid);
      albums.push(view);
      if (albums.length >= 30) break;
    }
    if (this.searches.size >= SEARCH_KEEP) this.searches.delete(this.searches.keys().next().value!);
    this.searches.set(key, { at: this.now(), albums });
    return albums;
  }

  /** One album by its release group id (looked up again, never taken from the viewer); null: unknown. */
  async album(mbid: string): Promise<MusicBrainzAlbum | null> {
    if (!this.enabled() || !MBID.test(mbid)) return null;
    const m = this.deps.settings.get().musicbrainz;
    const parsed = groupSchema.safeParse(await this.get(m.url, m.contact, `/ws/2/release-group/${mbid.toLowerCase()}?inc=artist-credits&fmt=json`, true));
    return parsed.success ? groupView(parsed.data) : null;
  }

  /** Looks at the albums not asked about yet (one round; another round runs while it is busy: it waits for that one). */
  run(): Promise<void> {
    if (this.running) return this.running;
    if (!this.enabled()) return Promise.resolve();
    this.running = this.round()
      .catch((err) => {
        this.lastError = (err as Error).message;
        log.warn(`MusicBrainz: ${(err as Error).message}`);
      })
      .finally(() => (this.running = null));
    return this.running;
  }

  /** Every album is asked about again (after the administrator changed the settings, or by hand). */
  again(): void {
    this.deps.db.update(musicAlbums).set({ metadataCheckedAt: null }).run();
  }

  private async round(): Promise<void> {
    const { db } = this.deps;
    const albums = db
      .select({ album: musicAlbums, artist: musicArtists })
      .from(musicAlbums)
      .innerJoin(musicArtists, eq(musicArtists.id, musicAlbums.artistId))
      .where(or(isNull(musicAlbums.metadataCheckedAt), and(isNull(musicAlbums.mbid), lt(musicAlbums.metadataCheckedAt, this.now() - RETRY_UNKNOWN_MS))))
      .orderBy(asc(musicAlbums.id))
      .limit(PER_ROUND)
      .all();
    for (const { album, artist } of albums) {
      if (!this.enabled()) return;
      const group = await this.find(album.mbid, album.title, album.compilation ? null : artist.name);
      const patch: Partial<typeof musicAlbums.$inferInsert> = { metadataCheckedAt: this.now() };
      if (group) {
        patch.mbid = group.id.toLowerCase();
        if (!album.year) patch.year = yearOf(group['first-release-date']);
        if (!album.genre) patch.genre = topGenre(group.genres);
        const credit = group['artist-credit']?.[0]?.artist;
        if (credit && MBID.test(credit.id) && !artist.mbid && !album.compilation && musicKey(credit.name) === artist.key) {
          db.update(musicArtists).set({ mbid: credit.id.toLowerCase() }).where(eq(musicArtists.id, artist.id)).run();
        }
        if (this.deps.settings.get().musicbrainz.covers && !album.coverFile && !album.coverTrackId && !album.fetchedCover) {
          const file = await this.cover(album.id, patch.mbid);
          if (file) patch.fetchedCover = file;
        }
      }
      db.update(musicAlbums).set(patch).where(eq(musicAlbums.id, album.id)).run();
    }
    this.lastError = null;
  }

  /** The release group of an album: by its id when the tags have one, else a search on its title and artist. */
  private async find(mbid: string | null, title: string, artist: string | null): Promise<Group | null> {
    const m = this.deps.settings.get().musicbrainz;
    if (mbid && MBID.test(mbid)) {
      const data = await this.get(m.url, m.contact, `/ws/2/release-group/${mbid}?inc=genres+artist-credits&fmt=json`, true);
      const parsed = groupSchema.safeParse(data);
      return parsed.success ? parsed.data : null;
    }
    const query = artist ? `releasegroup:${phrase(title)} AND artist:${phrase(artist)}` : `releasegroup:${phrase(title)}`;
    const data = await this.get(m.url, m.contact, `/ws/2/release-group?query=${encodeURIComponent(query)}&limit=5&fmt=json`);
    const parsed = searchSchema.safeParse(data);
    if (!parsed.success) return null;
    const hit = parsed.data['release-groups'].find((g) => (g.score ?? 0) >= MIN_SCORE && MBID.test(g.id) && musicKey(g.title) === musicKey(title));
    if (!hit) return null;
    // A search answer has no genres: ask for the group itself.
    const full = groupSchema.safeParse(await this.get(m.url, m.contact, `/ws/2/release-group/${hit.id}?inc=genres+artist-credits&fmt=json`, true));
    return full.success ? full.data : hit;
  }

  /** The front cover of a release group from the Cover Art Archive, saved in the data folder; null: none. */
  private async cover(albumId: number, mbid: string | undefined): Promise<string | null> {
    if (!mbid) return null;
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(`${COVER_ART_URL}/release-group/${mbid}/front-500`, { headers: { 'User-Agent': this.agent(this.deps.settings.get().musicbrainz.contact) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return null;
    }
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !/^image\/(jpeg|png|webp)/.test(type)) return null;
    const bytes = await readCapped(response, MAX_COVER_BYTES).catch(() => null);
    if (!bytes?.length) return null;
    await fs.promises.mkdir(this.deps.coverDir, { recursive: true });
    const file = path.join(this.deps.coverDir, `${albumId}${type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : '.jpg'}`);
    await fs.promises.writeFile(file, bytes);
    return file;
  }

  private agent(contact: string): string {
    return `Vidalune/${APP_VERSION} ( ${contact} )`;
  }

  private async get(baseUrl: string, contact: string, resource: string, missingIsNull = false): Promise<unknown> {
    const url = new URL(resource, baseUrl.replace(/\/+$/, '') + '/');
    // MusicBrainz's own server allows one request a second; an own copy has no such limit.
    if (url.origin === MUSICBRAINZ_URL) {
      const wait = this.lastCall + PUBLIC_GAP_MS - this.now();
      if (wait > 0) await (this.deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(wait);
    }
    this.lastCall = this.now();
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), { headers: { 'User-Agent': this.agent(contact), Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? 'MusicBrainz did not answer in time. Try again later.' : 'Could not reach MusicBrainz. Check the address.');
    }
    if (missingIsNull && (response.status === 404 || response.status === 400)) return null;
    if (response.status === 503) throw new HttpError(502, 'MusicBrainz is busy (too many requests). It tries again later.');
    if (response.status === 403) throw new HttpError(502, 'MusicBrainz refused the request. Check the contact address.');
    if (!response.ok) throw new HttpError(502, `MusicBrainz returned an error (${response.status}).`);
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'MusicBrainz returned an invalid response.');
    }
  }
}
