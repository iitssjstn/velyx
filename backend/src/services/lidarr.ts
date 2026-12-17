import { z } from 'zod';
import { HttpError } from '../http-error.js';
import { downloadProgress, type Download } from './seerr.js';
import type { SettingsService } from './settings.js';
import type { FetchLike } from './tmdb.js';

const TIMEOUT_MS = 10_000;
/** How long Lidarr's queue and albums are used before asking again. */
const FRESH_MS = 15_000;

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMbid = (value: string) => MBID.test(value);
/** Lidarr's metadata server does not know the album (yet): it often lags behind MusicBrainz. */
export const LIDARR_UNKNOWN = 'Lidarr does not know this album yet. Its metadata server can lag behind MusicBrainz; Vidalune tries again by itself.';

const imageSchema = z.object({ coverType: z.string().max(40).optional(), url: z.string().max(2000).nullable().optional(), remoteUrl: z.string().max(2000).nullable().optional() }).passthrough();
const lookupArtistSchema = z.object({ foreignArtistId: z.string().max(80), artistName: z.string().max(500) }).passthrough();
const lookupAlbumSchema = z
  .object({
    foreignAlbumId: z.string().max(80),
    title: z.string().max(500),
    releaseDate: z.string().max(40).nullable().optional(),
    albumType: z.string().max(80).nullable().optional(),
    images: z.array(imageSchema).max(50).optional(),
    artist: lookupArtistSchema.optional(),
  })
  .passthrough();
const lookupSchema = z.array(lookupAlbumSchema).max(500);
const albumSchema = z
  .object({
    id: z.number().int().positive(),
    foreignAlbumId: z.string().max(80),
    monitored: z.boolean().optional(),
    statistics: z.object({ trackFileCount: z.number().optional(), trackCount: z.number().optional(), totalTrackCount: z.number().optional(), percentOfTracks: z.number().optional() }).passthrough().nullable().optional(),
  })
  .passthrough();
const albumsSchema = z.array(albumSchema).max(20_000);
const artistsSchema = z.array(z.object({ id: z.number().int().positive(), foreignArtistId: z.string().max(80) }).passthrough()).max(20_000);
const statusSchema = z.object({ version: z.string().max(80).optional() }).passthrough();
const choicesSchema = z.array(z.object({ id: z.number().int().positive(), name: z.string().max(200) }).passthrough()).max(500);
const foldersSchema = z.array(z.object({ path: z.string().max(1000), freeSpace: z.number().nullable().optional() }).passthrough()).max(500);
const queueSchema = z
  .object({
    records: z
      .array(
        z
          .object({
            albumId: z.number().int().nullable().optional(),
            size: z.number().nullable().optional(),
            sizeleft: z.number().nullable().optional(),
            status: z.string().max(80).nullable().optional(),
            trackedDownloadStatus: z.string().max(80).nullable().optional(),
            estimatedCompletionTime: z.string().max(80).nullable().optional(),
          })
          .passthrough(),
      )
      .max(5000),
  })
  .passthrough();

/** An album Lidarr can fetch, as a viewer sees it when searching. */
export interface LidarrAlbum {
  mbid: string;
  artistMbid: string;
  title: string;
  artist: string;
  year: number | null;
  type: string | null;
  cover: string | null;
}

export interface LidarrChoice {
  id: number;
  name: string;
}

/** Where an album stands in Lidarr: there (all tracks), being fetched (with how far), or wanted. */
export type LidarrState = { state: 'available' } | { state: 'fetching'; download: Download } | { state: 'wanted' } | { state: 'missing' };

type RawAlbum = z.infer<typeof lookupAlbumSchema>;

/** The picture hosts Lidarr's covers come from, which also answer over https. */
const PICTURE_HOSTS = /^(?:[a-z0-9-]+\.)*(?:coverartarchive\.org|archive\.org|imagecache\.lidarr\.audio)$/i;

/** An https address for a picture: Lidarr often gives the Cover Art Archive's as plain http. */
function httpsPicture(raw: string | null | undefined): string | null {
  if (!raw || /[\s"'<>]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' && PICTURE_HOSTS.test(url.hostname)) url.protocol = 'https:';
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The album's cover: one Lidarr gives, else the Cover Art Archive's front of the release group (singles
 * and new releases often come without pictures from Lidarr; the archive has most of them).
 */
function coverOf(album: RawAlbum): string | null {
  const images = album.images ?? [];
  for (const image of [...images.filter((i) => i.coverType === 'cover'), ...images]) {
    const url = httpsPicture(image.remoteUrl) ?? httpsPicture(image.url);
    if (url) return url;
  }
  return isMbid(album.foreignAlbumId) ? `https://coverartarchive.org/release-group/${album.foreignAlbumId.toLowerCase()}/front-250` : null;
}

function yearOf(date: string | null | undefined): number | null {
  const m = /^(\d{4})/.exec(date ?? '');
  const year = m ? Number(m[1]) : 0;
  return year > 1800 ? year : null;
}

export function albumView(album: RawAlbum): LidarrAlbum | null {
  if (!isMbid(album.foreignAlbumId) || !album.artist || !isMbid(album.artist.foreignArtistId)) return null;
  return {
    mbid: album.foreignAlbumId.toLowerCase(),
    artistMbid: album.artist.foreignArtistId.toLowerCase(),
    title: album.title,
    artist: album.artist.artistName,
    year: yearOf(album.releaseDate),
    type: album.albumType ?? null,
    cover: coverOf(album),
  };
}

/**
 * Lidarr (optional): administrators set its address, API key and where it puts music; viewers search
 * albums through it and ask for them. The key never leaves the server.
 */
export class LidarrService {
  private queue: { at: number; records: Promise<z.infer<typeof queueSchema>['records']> } | null = null;
  private albums: { at: number; list: Promise<z.infer<typeof albumsSchema>> } | null = null;

  constructor(private readonly deps: { settings: SettingsService; fetchImpl?: FetchLike; now?: () => number }) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  configured(): boolean {
    const l = this.deps.settings.get().lidarr;
    return Boolean(l.url && l.apiKey);
  }

  /** Requests can be sent: connected, with a quality profile, a metadata profile and a folder chosen. */
  ready(): boolean {
    const l = this.deps.settings.get().lidarr;
    return this.configured() && l.qualityProfileId !== null && l.metadataProfileId !== null && Boolean(l.rootFolder);
  }

  safeConfig() {
    const l = this.deps.settings.get().lidarr;
    return { url: l.url, hasKey: Boolean(l.apiKey), qualityProfileId: l.qualityProfileId, metadataProfileId: l.metadataProfileId, rootFolder: l.rootFolder, ready: this.ready() };
  }

  forget(): void {
    this.queue = null;
    this.albums = null;
  }

  async test(url: string, apiKey: string): Promise<{ version: string | null }> {
    const parsed = statusSchema.safeParse(await this.call(url, apiKey, 'system/status'));
    if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected status response.');
    return { version: parsed.data.version ?? null };
  }

  async testSaved(): Promise<{ version: string | null }> {
    const l = this.config();
    return this.test(l.url, l.apiKey);
  }

  /** The quality profiles, metadata profiles and root folders of Lidarr, to choose from. */
  async options(): Promise<{ qualityProfiles: LidarrChoice[]; metadataProfiles: LidarrChoice[]; rootFolders: Array<{ path: string; freeSpace: number | null }> }> {
    const [quality, metadata, folders] = await Promise.all([this.saved('qualityprofile'), this.saved('metadataprofile'), this.saved('rootfolder')]);
    const q = choicesSchema.safeParse(quality);
    const m = choicesSchema.safeParse(metadata);
    const f = foldersSchema.safeParse(folders);
    if (!q.success || !m.success || !f.success) throw new HttpError(502, 'Lidarr returned an unexpected response.');
    return {
      qualityProfiles: q.data.map((p) => ({ id: p.id, name: p.name })),
      metadataProfiles: m.data.map((p) => ({ id: p.id, name: p.name })),
      rootFolders: f.data.map((x) => ({ path: x.path, freeSpace: x.freeSpace ?? null })),
    };
  }

  /** Albums by name or artist, as Lidarr finds them on its metadata server. */
  async search(term: string): Promise<LidarrAlbum[]> {
    const parsed = lookupSchema.safeParse(await this.saved(`album/lookup?term=${encodeURIComponent(term)}`));
    if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected search response.');
    const seen = new Set<string>();
    const out: LidarrAlbum[] = [];
    for (const raw of parsed.data) {
      const view = albumView(raw);
      if (!view || seen.has(view.mbid)) continue;
      seen.add(view.mbid);
      out.push(view);
      if (out.length >= 30) break;
    }
    return out;
  }

  /** One album by its MusicBrainz release group id (what was asked for is looked up again, never taken from the viewer). */
  async album(mbid: string): Promise<LidarrAlbum | null> {
    const parsed = lookupSchema.safeParse(await this.saved(`album/lookup?term=${encodeURIComponent(`lidarr:${mbid}`)}`));
    if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected search response.');
    const raw = parsed.data.find((a) => a.foreignAlbumId.toLowerCase() === mbid.toLowerCase());
    return raw ? albumView(raw) : null;
  }

  /**
   * Lidarr fetches this album: when it knows the album already (its artist is in Lidarr), the album is
   * followed and searched for; otherwise the album is added (with its artist, who is followed for this
   * album only) and searched for at once.
   */
  async add(mbid: string): Promise<void> {
    if (!this.ready()) throw new HttpError(409, 'Choose a quality profile, a metadata profile and a folder for Lidarr first.');
    const l = this.config();
    const existing = await this.findAlbum(mbid, true);
    if (existing) {
      await this.saved('album/monitor', 'PUT', { albumIds: [existing.id], monitored: true });
      await this.saved('command', 'POST', { name: 'AlbumSearch', albumIds: [existing.id] });
      this.forget();
      return;
    }
    const lookup = lookupSchema.safeParse(await this.saved(`album/lookup?term=${encodeURIComponent(`lidarr:${mbid}`)}`));
    const raw = lookup.success ? lookup.data.find((a) => a.foreignAlbumId.toLowerCase() === mbid.toLowerCase()) : undefined;
    if (!raw?.artist) throw new HttpError(502, LIDARR_UNKNOWN);
    const artists = artistsSchema.safeParse(await this.saved('artist'));
    const known = artists.success ? artists.data.find((a) => a.foreignArtistId.toLowerCase() === raw.artist!.foreignArtistId.toLowerCase()) : undefined;
    await this.saved('album', 'POST', {
      ...raw,
      monitored: true,
      addOptions: { addType: 'automatic', searchForNewAlbum: true },
      artist: {
        ...raw.artist,
        ...(known ? { id: known.id } : {}),
        qualityProfileId: l.qualityProfileId,
        metadataProfileId: l.metadataProfileId,
        rootFolderPath: l.rootFolder,
        monitored: true,
        monitorNewItems: 'none',
        addOptions: { monitor: 'none', searchForMissingAlbums: false },
      },
    });
    this.forget();
  }

  /** The MusicBrainz id of an artist by name, as Lidarr's metadata server knows it (an exact name match only). */
  async artistMbid(name: string): Promise<string | null> {
    const parsed = z.array(lookupArtistSchema).max(500).safeParse(await this.saved(`artist/lookup?term=${encodeURIComponent(name)}`));
    if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected artist response.');
    const key = (v: string) => v.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const hit = parsed.data.find((a) => key(a.artistName) === key(name) && MBID.test(a.foreignArtistId));
    return hit ? hit.foreignArtistId.toLowerCase() : null;
  }

  /** MusicBrainz ids of every artist Lidarr already has (lowercase). */
  async artistMbids(): Promise<Set<string>> {
    const parsed = artistsSchema.safeParse(await this.saved('artist'));
    if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected artist response.');
    return new Set(parsed.data.map((a) => a.foreignArtistId.toLowerCase()));
  }

  /** Where these albums stand in Lidarr (by MusicBrainz release group id). */
  async states(mbids: string[]): Promise<Map<string, LidarrState>> {
    const out = new Map<string, LidarrState>();
    if (!mbids.length) return out;
    const [albums, queue] = await Promise.all([this.cachedAlbums(), this.cachedQueue()]);
    for (const mbid of mbids) {
      const album = albums.find((a) => a.foreignAlbumId.toLowerCase() === mbid.toLowerCase());
      if (!album) {
        out.set(mbid, { state: 'missing' });
        continue;
      }
      const s = album.statistics;
      const total = s?.trackCount || s?.totalTrackCount || 0;
      if ((s?.percentOfTracks ?? 0) >= 100 || (total > 0 && (s?.trackFileCount ?? 0) >= total)) {
        out.set(mbid, { state: 'available' });
        continue;
      }
      const records = queue.filter((r) => r.albumId === album.id);
      const download = records.length
        ? downloadProgress(
            records.map((r) => ({
              size: r.size ?? undefined,
              sizeLeft: r.sizeleft ?? undefined,
              status: (r.trackedDownloadStatus === 'warning' || r.trackedDownloadStatus === 'error' ? 'warning' : r.status) ?? undefined,
              estimatedCompletionTime: r.estimatedCompletionTime ?? undefined,
            })),
          )
        : null;
      out.set(mbid, download ? { state: 'fetching', download } : album.monitored ? { state: 'wanted' } : { state: 'missing' });
    }
    return out;
  }

  private async findAlbum(mbid: string, fresh = false) {
    if (fresh) this.albums = null;
    return (await this.cachedAlbums()).find((a) => a.foreignAlbumId.toLowerCase() === mbid.toLowerCase()) ?? null;
  }

  private cachedAlbums(): Promise<z.infer<typeof albumsSchema>> {
    if (this.albums && this.now() - this.albums.at < FRESH_MS) return this.albums.list;
    const list = this.saved('album').then((data) => {
      const parsed = albumsSchema.safeParse(data);
      if (!parsed.success) throw new HttpError(502, 'Lidarr returned an unexpected library response.');
      return parsed.data;
    });
    this.albums = { at: this.now(), list };
    list.catch(() => (this.albums = null));
    return list;
  }

  private cachedQueue() {
    if (this.queue && this.now() - this.queue.at < FRESH_MS) return this.queue.records;
    const records = this.saved('queue?page=1&pageSize=500&includeUnknownArtistItems=false').then((data) => {
      const parsed = queueSchema.safeParse(data);
      return parsed.success ? parsed.data.records : [];
    });
    this.queue = { at: this.now(), records };
    records.catch(() => (this.queue = null));
    return records;
  }

  private config() {
    const l = this.deps.settings.get().lidarr;
    if (!l.url || !l.apiKey) throw new HttpError(409, 'Lidarr is not configured.');
    return l;
  }

  private saved(resource: string, method = 'GET', body?: unknown): Promise<unknown> {
    const l = this.config();
    return this.call(l.url, l.apiKey, resource, method, body);
  }

  private async call(baseUrl: string, apiKey: string, resource: string, method = 'GET', body?: unknown): Promise<unknown> {
    const url = new URL(baseUrl);
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/v1/${resource.split('?')[0]}`;
    const query = resource.split('?')[1];
    if (query) url.search = query;
    let response: Response;
    try {
      response = await (this.deps.fetchImpl ?? fetch)(url.toString(), {
        method,
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(resource.startsWith('album/lookup') ? 30_000 : TIMEOUT_MS),
      });
    } catch (error) {
      const timeout = (error as Error).name === 'TimeoutError';
      throw new HttpError(502, timeout ? 'Lidarr did not answer in time. Try again later.' : 'Could not reach Lidarr. Check its address.');
    }
    if (response.status === 401 || response.status === 403) throw new HttpError(502, 'Lidarr refused the API key. Check the key in its settings.');
    if (response.status === 404) throw new HttpError(502, 'Could not find the Lidarr API. Check its address and URL base path.');
    if (response.status === 400 || response.status === 409) {
      let why = '';
      try {
        const data = (await response.json()) as unknown;
        const list = Array.isArray(data) ? data : [data];
        why = list.map((x) => (x && typeof x === 'object' && 'errorMessage' in x ? String((x as { errorMessage: unknown }).errorMessage) : '')).filter(Boolean).join(' ').slice(0, 300);
      } catch {
        /* no reason given */
      }
      throw new HttpError(502, why ? `Lidarr refused it: ${why}` : `Lidarr returned an error (${response.status}).`);
    }
    if (!response.ok) throw new HttpError(502, `Lidarr returned an error (${response.status}).`);
    if (response.status === 204 || method !== 'GET') return null;
    try {
      return await response.json();
    } catch {
      throw new HttpError(502, 'Lidarr returned an invalid response.');
    }
  }
}
