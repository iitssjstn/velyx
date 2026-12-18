import { api, qs } from './api';

export interface MusicTrack {
  id: number;
  title: string;
  artist: string;
  artistId: number;
  albumId: number;
  album: string;
  disc: number | null;
  number: number | null;
  durationSec: number | null;
  codec: string | null;
  bitDepth: number | null;
  sampleRate: number | null;
  lossless: boolean;
  cover: string | null;
  playable: boolean;
  favorite: boolean;
}

export interface MusicAlbumCard {
  id: number;
  title: string;
  artist: string;
  artistId: number;
  year: number | null;
  compilation: boolean;
  tracks: number;
  cover: string | null;
  favorite: boolean;
  addedAt: number;
}

export interface MusicAlbum extends MusicAlbumCard {
  genre: string | null;
  durationSec: number;
  discs: number;
  tracks: number;
  trackList: MusicTrack[];
}

export interface MusicArtistCard {
  id: number;
  name: string;
  albums: number;
  cover: string | null;
  favorite: boolean;
}

export interface MusicArtist {
  id: number;
  name: string;
  cover: string | null;
  favorite: boolean;
  albums: MusicAlbumCard[];
  appearsOn: MusicAlbumCard[];
  topTracks: MusicTrack[];
}

export interface MusicOverview {
  enabled: boolean;
  albums: number;
  artists: number;
  tracks: number;
  recentlyAdded: MusicAlbumCard[];
  recentlyPlayed: MusicAlbumCard[];
  /** How far this profile is towards radios of its own (none until it listened enough). */
  radio?: RadioProgress;
  /** Artists to start a radio from: the ones this profile plays most (once it listened enough). */
  radioArtists: MusicArtistCard[];
  /** Radios for the genres this profile listens to most (once it listened enough). */
  radioGenres?: MusicGenreRadio[];
}
export interface RadioProgress {
  ready: boolean;
  plays: number;
  artists: number;
  needPlays: number;
  needArtists: number;
}
/** A genre of the music here, for the Genres tab and its own page. */
export interface MusicGenre {
  /** As the server matches it ("indie rock"). */
  genre: string;
  /** As shown ("Indie Rock"). */
  name: string;
  albums: number;
  tracks: number;
  cover: string | null;
}

/** The genres in a tag as the server reads them ("Synthwave; Dream-Pop" → synthwave, dream pop), each with its shown name. */
export function genresIn(text: string | null | undefined): Array<{ genre: string; name: string }> {
  if (!text) return [];
  const out = new Map<string, string>();
  for (const part of text.split(/[;,/|]+/)) {
    const genre = part.trim().toLowerCase().replace(/\s+/g, ' ').replace(/-/g, ' ');
    if (genre && !out.has(genre)) out.set(genre, genre.replace(/\b\p{L}/gu, (c) => c.toUpperCase()));
  }
  return [...out].map(([genre, name]) => ({ genre, name }));
}

export const genreHref = (genre: string) => `/music/genres/${encodeURIComponent(genre)}`;

export interface MusicGenreRadio {
  /** As the server matches it ("indie rock"). */
  genre: string;
  /** As shown ("Indie Rock"). */
  name: string;
  tracks: number;
  cover: string | null;
}

/** The greeting at the top of Music, by the hour of the day. */
export function musicGreeting(hour: number): 'music.greetMorning' | 'music.greetAfternoon' | 'music.greetEvening' | 'music.greetNight' {
  if (hour >= 5 && hour < 12) return 'music.greetMorning';
  if (hour >= 12 && hour < 18) return 'music.greetAfternoon';
  if (hour >= 18) return 'music.greetEvening';
  return 'music.greetNight';
}

/** The albums for the quick picks at the top: what was played last, filled up with what came in last, at most eight. */
export function quickPicks(played: MusicAlbumCard[], added: MusicAlbumCard[], max = 8): MusicAlbumCard[] {
  const out: MusicAlbumCard[] = [];
  const seen = new Set<number>();
  for (const album of [...played, ...added]) {
    if (out.length >= max) break;
    if (seen.has(album.id)) continue;
    seen.add(album.id);
    out.push(album);
  }
  return out;
}

export interface MusicPlayback {
  trackId: number;
  direct: boolean;
  streamUrl: string;
  durationSec: number | null;
  serverId?: string | null;
  directPlayback?: { endpoints: Array<{ type: 'lan' | 'public'; url: string }>; atHome: boolean; token: string };
}

export interface Page<T> {
  items: T[];
  total: number;
}

export const musicApi = {
  overview: () => api.get<MusicOverview>('/api/music'),
  albums: (params: { q?: string; sort?: 'title' | 'artist' | 'year' | 'added'; genre?: string; favorites?: boolean; limit?: number; offset?: number }) =>
    api.get<Page<MusicAlbumCard>>(`/api/music/albums${qs({ ...params, favorites: params.favorites ? 1 : undefined })}`),
  album: async (id: number) => {
    const raw = await api.get<MusicAlbumCard & { genre: string | null; durationSec: number; discs: number; tracks: MusicTrack[] }>(`/api/music/albums/${id}`);
    return { ...raw, tracks: raw.tracks.length, trackList: raw.tracks } satisfies MusicAlbum;
  },
  artists: (params: { q?: string; favorites?: boolean; limit?: number; offset?: number }) =>
    api.get<Page<MusicArtistCard>>(`/api/music/artists${qs({ ...params, favorites: params.favorites ? 1 : undefined })}`),
  artist: (id: number) => api.get<MusicArtist>(`/api/music/artists/${id}`),
  genres: () => api.get<{ items: MusicGenre[] }>('/api/music/genres'),
  genre: (genre: string) => api.get<MusicGenre>(`/api/music/genres/${encodeURIComponent(genre)}`),
  tracks: (params: { q?: string; favorites?: boolean; limit?: number; offset?: number }) =>
    api.get<Page<MusicTrack>>(`/api/music/tracks${qs({ ...params, favorites: params.favorites ? 1 : undefined })}`),
  playback: (id: number) => api.get<MusicPlayback>(`/api/music/tracks/${id}/playback`),
  played: (trackId: number) => api.post<{ ok: true }>('/api/music/plays', { trackId }),
  radio: (seed: RadioSeed, exclude: number[] = [], count = 20) =>
    api.post<{ tracks: MusicTrack[] }>('/api/music/radio', { ...seed, count, ...(exclude.length ? { exclude: exclude.slice(-RADIO_EXCLUDE) } : {}) }),
  favorite: (kind: 'track' | 'album' | 'artist', id: number, on: boolean) =>
    on ? api.put<{ favorite: boolean }>(`/api/music/favorites/${kind}/${id}`) : api.del<{ favorite: boolean }>(`/api/music/favorites/${kind}/${id}`),
};

const bareAddress = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[');

/**
 * Where a track plays from: the page itself when the page is the server, else the server's own
 * address with a token for that one track (music never goes through vidalune.com). The earliest
 * address in the list that answers wins.
 */
export async function musicSource(info: MusicPlayback, pageOrigin: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const page = new URL(pageOrigin);
  const hostedApp = page.hostname.toLowerCase() === 'app.vidalune.com';
  const direct = info.directPlayback;
  const bases = (direct?.endpoints ?? []).flatMap((endpoint) => {
    if (endpoint.type === 'lan' && direct?.atHome === false) return [];
    try {
      const base = new URL(endpoint.url);
      if (!['https:', 'http:'].includes(base.protocol)) return [];
      if (hostedApp && (bareAddress(base.hostname) || base.origin === page.origin)) return [];
      return [base];
    } catch {
      return [];
    }
  });
  const withToken = (base: URL) => {
    const url = new URL(info.streamUrl, base.origin);
    url.searchParams.set('cast', direct!.token);
    return url.toString();
  };
  if (!hostedApp && (!bases.length || bases[0]!.origin === page.origin)) return info.streamUrl;
  if (!bases.length) throw new Error('direct');
  const answers = bases.map(async (base) => {
    if (base.origin === page.origin) return true;
    const probe = new URL(withToken(base));
    const response = await fetchImpl(probe, { method: 'HEAD', mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout(2500) });
    return response.ok;
  });
  for (let i = 0; i < bases.length; i++) {
    const ok = await answers[i]!.catch(() => false);
    if (ok) return bases[i]!.origin === page.origin ? info.streamUrl : withToken(bases[i]!);
  }
  if (!hostedApp) return info.streamUrl;
  throw new Error('direct');
}

export type Repeat = 'off' | 'all' | 'one';

/** What a radio starts from: a track, an album or an artist. */
export type RadioSeed = { kind: 'track' | 'album' | 'artist'; id: number } | { kind: 'genre'; genre: string };
/** Tracks the radio is told it played already (the most recent ones). */
export const RADIO_EXCLUDE = 500;
/** More tracks are fetched when fewer than this many are left after the one playing. */
export const RADIO_AHEAD = 2;

/** Whether the player should fetch more (radio, or "keep playing" at the end of a list): not when repeating. */
export function wantsMore(state: QueueState, keepPlaying: boolean): boolean {
  return keepPlaying && state.index >= 0 && state.repeat === 'off' && state.tracks.length - state.index - 1 < RADIO_AHEAD;
}

/** The ids already in the queue (the radio leaves them out). */
export function queuedIds(state: QueueState): number[] {
  return [...new Set(state.tracks.map((t) => t.id))];
}

/** Adds radio tracks at the end, leaving out what is in the queue already. */
export function appendRadio(state: QueueState, tracks: MusicTrack[]): QueueState {
  const have = new Set(state.tracks.map((t) => t.id));
  const fresh = tracks.filter((t) => t.playable && !have.has(t.id));
  return fresh.length ? enqueue(state, fresh, false) : state;
}

export interface QueueState {
  /** The tracks in the order they play (shuffled when shuffle is on). */
  tracks: MusicTrack[];
  /** The order they were added in, to go back to when shuffle goes off. */
  original: MusicTrack[];
  index: number;
  shuffle: boolean;
  repeat: Repeat;
}

export const emptyQueue: QueueState = { tracks: [], original: [], index: -1, shuffle: false, repeat: 'off' };

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const playableOnly = (tracks: MusicTrack[]) => tracks.filter((t) => t.playable);

/** Plays a list from one of its tracks; with shuffle on that track goes first and the rest is mixed. */
export function playList(state: QueueState, tracks: MusicTrack[], startId: number | null, random = Math.random): QueueState {
  const list = playableOnly(tracks);
  if (!list.length) return state;
  const start = Math.max(0, list.findIndex((t) => t.id === startId));
  if (!state.shuffle) return { ...state, tracks: list, original: list, index: start };
  const first = list[start]!;
  return { ...state, tracks: [first, ...shuffled(list.filter((t) => t !== first), random)], original: list, index: 0 };
}

/** Adds tracks right after the current one ("Play next") or at the end. */
export function enqueue(state: QueueState, tracks: MusicTrack[], next: boolean): QueueState {
  const list = playableOnly(tracks);
  if (!list.length) return state;
  if (state.index < 0) return { ...state, tracks: list, original: list, index: 0 };
  const at = next ? state.index + 1 : state.tracks.length;
  const updated = [...state.tracks.slice(0, at), ...list, ...state.tracks.slice(at)];
  return { ...state, tracks: updated, original: next ? updated : [...state.original, ...list] };
}

/** Takes one place out of the queue (not the one playing). */
export function removeAt(state: QueueState, position: number): QueueState {
  if (position === state.index || position < 0 || position >= state.tracks.length) return state;
  const removed = state.tracks[position]!;
  const tracks = state.tracks.filter((_, i) => i !== position);
  return { ...state, tracks, original: state.original.filter((t) => t !== removed), index: position < state.index ? state.index - 1 : state.index };
}

/** The place to play after this one: null at the end (unless repeating). `ended`: the track played out. */
export function nextIndex(state: QueueState, ended: boolean): number | null {
  if (state.index < 0) return null;
  if (ended && state.repeat === 'one') return state.index;
  if (state.index + 1 < state.tracks.length) return state.index + 1;
  return state.repeat === 'all' && state.tracks.length ? 0 : null;
}

export function previousIndex(state: QueueState): number {
  if (state.index > 0) return state.index - 1;
  return state.repeat === 'all' ? state.tracks.length - 1 : 0;
}

/** Shuffle on: the rest of the queue after the current track is mixed. Off: the original order, at the same track. */
export function toggleShuffle(state: QueueState, random = Math.random): QueueState {
  const current = state.tracks[state.index];
  if (state.shuffle) {
    return { ...state, shuffle: false, tracks: state.original, index: current ? Math.max(0, state.original.indexOf(current)) : state.index };
  }
  if (!current) return { ...state, shuffle: true };
  const rest = state.original.filter((t) => t !== current);
  return { ...state, shuffle: true, tracks: [current, ...shuffled(rest, random)], index: 0 };
}

export function cycleRepeat(repeat: Repeat): Repeat {
  return repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
}

/** "3:07" or "1:02:07". */
export function trackTime(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

/** "FLAC 24-bit / 96 kHz", "MP3", or null. */
export function qualityLabel(track: Pick<MusicTrack, 'codec' | 'bitDepth' | 'sampleRate' | 'lossless'>): string | null {
  if (!track.codec) return null;
  const name = track.codec.startsWith('pcm_') ? 'WAV' : track.codec === 'vorbis' ? 'Ogg' : track.codec.toUpperCase();
  if (!track.lossless || !track.bitDepth || !track.sampleRate) return name;
  const khz = track.sampleRate / 1000;
  return `${name} ${track.bitDepth}-bit / ${Number.isInteger(khz) ? khz : khz.toFixed(1)} kHz`;
}
