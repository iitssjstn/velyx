import type { Api } from './api';
import { endpointOrder } from './playback';
import { firstInOrder } from './reconnect';

/**
 * Music in the app (same server API, same queue rules as the website, frontend/src/lib/music.ts).
 * A track plays from the server's own address with a token for that one track: music never goes
 * through vidalune.com.
 */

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
  /** Artists to start a radio from: the ones this profile plays most, then others. */
  radioArtists?: MusicArtistCard[];
  radioGenres?: MusicGenreRadio[];
  radio?: RadioProgress;
}

/** What a radio starts from: a track, an album, an artist or a genre. */
export type RadioSeed = { kind: 'track' | 'album' | 'artist'; id: number } | { kind: 'genre'; genre: string };

/** How far the listener is towards their own radios (they come after enough listening). */
export interface RadioProgress {
  ready: boolean;
  plays: number;
  artists: number;
  needPlays: number;
  needArtists: number;
}

/** A radio for a genre the listener plays a lot. */
/** A genre of the music here, for the Genres tab and its own screen. */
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

export const genreHref = (genre: string) => `/music/genre/${encodeURIComponent(genre)}`;

export interface MusicGenreRadio {
  genre: string;
  name: string;
  tracks: number;
  cover: string | null;
}
/** Tracks the radio is told it played already (the most recent ones). */
export const RADIO_EXCLUDE = 500;
/** More tracks are fetched when fewer than this many are left after the one playing. */
export const RADIO_AHEAD = 2;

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

const query = (params: Record<string, string | number | boolean | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '' && v !== false)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v === true ? '1' : String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

type AlbumAnswer = MusicAlbumCard & { genre: string | null; durationSec: number; discs: number; tracks: MusicTrack[] };

export function musicApi(api: Api) {
  return {
    overview: () => api.get<MusicOverview>('/api/music'),
    albums: (params: { q?: string; sort?: 'title' | 'artist' | 'year' | 'added'; genre?: string; favorites?: boolean; limit?: number; offset?: number }) =>
      api.get<Page<MusicAlbumCard>>(`/api/music/albums${query(params)}`),
    album: async (id: number): Promise<MusicAlbum> => albumFrom(await api.get<AlbumAnswer>(`/api/music/albums/${id}`)),
    artists: (params: { q?: string; favorites?: boolean; limit?: number; offset?: number }) => api.get<Page<MusicArtistCard>>(`/api/music/artists${query(params)}`),
    artist: (id: number) => api.get<MusicArtist>(`/api/music/artists/${id}`),
    genres: () => api.get<{ items: MusicGenre[] }>('/api/music/genres'),
    genre: (genre: string) => api.get<MusicGenre>(`/api/music/genres/${encodeURIComponent(genre)}`),
    tracks: (params: { q?: string; favorites?: boolean; limit?: number; offset?: number }) => api.get<Page<MusicTrack>>(`/api/music/tracks${query(params)}`),
    playback: (id: number) => api.get<MusicPlayback>(`/api/music/tracks/${id}/playback`),
    radio: (seed: RadioSeed, exclude: number[] = [], count = 20) =>
      api.post<{ tracks: MusicTrack[] }>('/api/music/radio', { ...seed, count, ...(exclude.length ? { exclude: exclude.slice(-RADIO_EXCLUDE) } : {}) }),
    played: (trackId: number) => api.post<{ ok: true }>('/api/music/plays', { trackId }),
    favorite: (kind: 'track' | 'album' | 'artist', id: number, on: boolean) =>
      on ? api.put<{ favorite: boolean }>(`/api/music/favorites/${kind}/${id}`) : api.del<{ favorite: boolean }>(`/api/music/favorites/${kind}/${id}`),
  };
}

/** The server gives an album's tracks as a list; the app keeps the count apart. */
export function albumFrom(raw: AlbumAnswer): MusicAlbum {
  return { ...raw, tracks: raw.tracks.length, trackList: raw.tracks };
}

/** Where a track plays from, with the token for that one track (also opens its album's cover). */
export interface TrackSource {
  uri: string;
  /** The album cover from the same address, for the lock screen (which sends no sign-in). */
  artworkUrl: string | null;
}

/** No address of the server answered for this track. */
export class NoMusicEndpointError extends Error {
  constructor() {
    super('No direct address of the server answers.');
  }
}

/**
 * The address a track plays from: the server's own addresses are all asked at once (HEAD), the
 * earliest in the list that answers wins (at home the home address first). A server without such
 * addresses (opened on its own address, not linked) plays from the address the app uses.
 */
export async function trackSource(api: Api, info: MusicPlayback, cover: string | null, fetchImpl: typeof fetch = fetch): Promise<TrackSource> {
  const direct = info.directPlayback;
  if (!direct) return { uri: api.url(info.streamUrl), artworkUrl: null };
  if (!direct.endpoints.length || !direct.token) throw new NoMusicEndpointError();
  const withToken = (path: string, base: string) => {
    const url = new URL(path, `${base}/`);
    url.searchParams.set('cast', direct.token);
    return url.toString();
  };
  const found = await firstInOrder(endpointOrder(direct.endpoints, direct.atHome), async (endpoint) => {
    const response = await fetchImpl(withToken(info.streamUrl, new URL(endpoint.url).origin), { method: 'HEAD', signal: AbortSignal.timeout(4000) });
    return response.ok;
  });
  if (!found) throw new NoMusicEndpointError();
  const base = new URL(found.url).origin;
  return { uri: withToken(info.streamUrl, base), artworkUrl: cover ? withToken(cover, base) : null };
}

/** A play counts once 30 seconds or half the track (whichever comes first) have been heard. */
export function countsAsPlayed(heardSec: number, durationSec: number | null | undefined): boolean {
  const half = durationSec && durationSec > 0 ? durationSec / 2 : Infinity;
  return heardSec >= Math.min(30, half);
}

/** "Previous" within the first 3 seconds goes to the previous track, later back to the start of this one. */
export function previousRestarts(position: number): boolean {
  return position > 3;
}

export type Repeat = 'off' | 'all' | 'one';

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

/** Album covers in a grid: two across on a phone, more on a tablet; rows of covers a little smaller. */
export function albumGrid(width: number): { columns: number; itemWidth: number; gap: number; shelfWidth: number } {
  const gap = 12;
  const columns = width >= 1000 ? 5 : width >= 700 ? 4 : width >= 480 ? 3 : 2;
  const itemWidth = Math.floor((width - 32 - gap * (columns - 1)) / columns);
  return { columns, itemWidth, gap, shelfWidth: Math.min(180, Math.max(120, Math.floor(width * 0.38))) };
}

/**
 * The music overview on a TV: the quick picks as one row of large covers (a list of small rows looks lost
 * on a big screen), and the shelves below a bit smaller, like the rows on the other TV screens.
 */
export function tvMusicLayout(width: number): { pick: number; shelf: number } {
  return { pick: Math.round(Math.max(160, width * 0.2)), shelf: Math.round(Math.max(130, width * 0.16)) };
}

/** An album's tracks per disc (one group when the album has one disc or none is known). */
export function discGroups(tracks: MusicTrack[]): { disc: number | null; tracks: MusicTrack[] }[] {
  const groups: { disc: number | null; tracks: MusicTrack[] }[] = [];
  for (const track of tracks) {
    const last = groups[groups.length - 1];
    if (last && last.disc === track.disc) last.tracks.push(track);
    else groups.push({ disc: track.disc, tracks: [track] });
  }
  return groups;
}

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

/** The greeting at the top of Music, by the time of day. */
export function musicGreeting(hour: number): 'music.greetMorning' | 'music.greetAfternoon' | 'music.greetEvening' | 'music.greetNight' {
  if (hour >= 5 && hour < 12) return 'music.greetMorning';
  if (hour >= 12 && hour < 18) return 'music.greetAfternoon';
  if (hour >= 18) return 'music.greetEvening';
  return 'music.greetNight';
}

/** The albums for the quick picks at the top: what was played last, filled up with what came in last. */
export function quickPicks(played: MusicAlbumCard[], added: MusicAlbumCard[], max = 6): MusicAlbumCard[] {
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
