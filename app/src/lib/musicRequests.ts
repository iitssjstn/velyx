import type { Api } from './api';
import type { Download } from './download';
import type { MessageKey } from './i18n';

/** waiting: Lidarr did not know the album yet; Vidalune sends it again by itself. */
export type MusicRequestState = 'pending' | 'approved' | 'waiting' | 'available' | 'declined' | 'failed';

export interface MusicRequestStatus { enabled: boolean; instant: boolean }

/** An album Lidarr found, with whether it is here or asked for already. */
export interface MusicRequestResult {
  mbid: string;
  artistMbid: string;
  title: string;
  artist: string;
  year: number | null;
  type: string | null;
  cover: string | null;
  here: boolean;
  requested: MusicRequestState | null;
  /** What Lidarr itself has or looks for already (also without a request here). */
  lidarr?: LidarrHas | null;
}

export type LidarrHas = 'available' | 'fetching' | 'wanted';

/** What stands on a search result instead of the request button; null: it can be asked for. */
export type ResultMark = { kind: 'here' } | { kind: 'request'; state: MusicRequestState } | { kind: 'lidarr'; has: LidarrHas } | null;

export function resultMark(result: MusicRequestResult): ResultMark {
  if (result.here) return { kind: 'here' };
  if (result.requested && result.requested !== 'failed') return { kind: 'request', state: result.requested };
  if (result.lidarr) return { kind: 'lidarr', has: result.lidarr };
  return null;
}

/** A search result as it stands right after asking for it (before the list comes back). */
export function markAsked(results: MusicRequestResult[], mbid: string, state: MusicRequestState): MusicRequestResult[] {
  return results.map((r) => (r.mbid === mbid ? { ...r, requested: state } : r));
}

export interface MusicRequest {
  id: number;
  mbid: string;
  title: string;
  artist: string;
  year: number | null;
  cover: string | null;
  state: MusicRequestState;
  download: Download | null;
  declineReason: string | null;
  createdAt: number;
  /** Only in an administrator's list. */
  user?: string;
  error?: string | null;
}

/** Lidarr's settings as the server shows them (the key never comes back). */
export interface LidarrConfig { url: string; hasKey: boolean; qualityProfileId: number | null; metadataProfileId: number | null; rootFolder: string; ready: boolean; version?: string | null }
export interface LidarrOptions {
  qualityProfiles: Array<{ id: number; name: string }>;
  metadataProfiles: Array<{ id: number; name: string }>;
  rootFolders: Array<{ path: string; freeSpace: number | null }>;
}
export interface MusicBrainzStatus { enabled: boolean; albums: number; matched: number; waiting: number; covers: number; running: boolean; lastError: string | null }
export interface MusicBrainzConfig { enabled: boolean; contact: string; url: string; covers: boolean; status: MusicBrainzStatus }

export function musicRequestsApi(api: Api) {
  return {
    status: () => api.get<MusicRequestStatus>('/api/music/requests/status'),
    search: (q: string) => api.get<{ results: MusicRequestResult[] }>(`/api/music/requests/search?q=${encodeURIComponent(q)}`),
    list: () => api.get<{ items: MusicRequest[] }>('/api/music/requests'),
    ask: (mbid: string) => api.post<MusicRequest>('/api/music/requests', { mbid }),
    cancel: (id: number) => api.del<{ ok: boolean }>(`/api/music/requests/${id}`),
    approve: (id: number) => api.post<MusicRequest>(`/api/admin/music/requests/${id}/approve`),
    decline: (id: number, reason: string) => api.post<MusicRequest>(`/api/admin/music/requests/${id}/decline`, reason.trim() ? { reason: reason.trim() } : {}),
  };
}

/** What a search result offers: nothing to do when it is here or asked for (a failed request may be asked again). */
export function canAsk(result: MusicRequestResult): boolean {
  return resultMark(result) === null;
}

/** Whether a request is still going somewhere (so its list asks again in a while). */
export function stillOpen(items: MusicRequest[]): boolean {
  return items.some((r) => r.state === 'pending' || r.state === 'approved' || r.state === 'waiting');
}

export function requestTone(state: MusicRequestState): 'ok' | 'muted' | 'warn' {
  return state === 'available' ? 'ok' : state === 'declined' || state === 'failed' ? 'warn' : 'muted';
}

export function stateKey(state: MusicRequestState): MessageKey {
  return `musicRequests.state.${state}` as MessageKey;
}

/** The line under an album: artist, year, kind (and who asked, in an administrator's list). */
export function albumLine(parts: Array<string | number | null | undefined>): string {
  return parts.filter((p) => p !== null && p !== undefined && p !== '').join(' · ');
}

/** The body that saves Lidarr's profiles and folder (empty = none chosen). */
export function lidarrChoices(url: string, quality: number | null, metadata: number | null, folder: string) {
  return { url, qualityProfileId: quality, metadataProfileId: metadata, rootFolder: folder };
}

/** MusicBrainz asks every app for a way to reach its owner: an e-mail address or a web address. */
export function contactOk(text: string): boolean {
  const s = text.trim();
  return /^[^\s@()]+@[^\s@()]+\.[^\s@()]+$/.test(s) || /^https?:\/\/[^\s()]+$/.test(s);
}

/** The albums Lidarr found that are not on the server (what the library search above does not show). */
export function notOnServer(results: MusicRequestResult[]): MusicRequestResult[] {
  return results.filter((r) => !r.here);
}

/** New music the server found (ListenBrainz's similar artists that are not here yet), for administrators. */
export type DiscoveryState = 'suggested' | 'sent' | 'available' | 'failed';
export interface MusicDiscovery {
  id: number;
  artist: string;
  /** The artists here it is like. */
  because: string;
  albumMbid: string | null;
  title: string | null;
  year: number | null;
  cover: string | null;
  state: DiscoveryState;
  download: Download | null;
  error: string | null;
  sentAt: number | null;
  createdAt: number;
}
export interface MusicDiscoveries {
  active: boolean;
  discover: 'off' | 'suggest' | 'auto';
  perWeek: number;
  sentThisWeek: number;
  items: MusicDiscovery[];
  lastRound?: DiscoveryRound | null;
}

/** What the last round of looking for new music did, and why it did nothing (if so). */
export interface DiscoveryRound {
  at: number;
  seeds: number;
  found: number;
  sent: number;
  note: 'no-seeds' | 'full' | 'week-limit' | 'nothing-new' | 'lidarr' | null;
}

/** The line under New music about the last round. */
export function roundLine(round: DiscoveryRound | null | undefined): { key: `musicDiscover.round.${NonNullable<DiscoveryRound['note']> | 'done'}`; vars: Record<string, string | number> } | null {
  if (!round) return null;
  const time = new Date(round.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (round.note) return { key: `musicDiscover.round.${round.note}`, vars: { time } };
  return { key: 'musicDiscover.round.done', vars: { time, found: round.found, sent: round.sent } };
}
export interface ListenBrainzConfig {
  enabled: boolean;
  discover: 'off' | 'suggest' | 'auto';
  perWeek: number;
  status: { artists: number; similar: number; error: string | null; sentThisWeek: number; lidarr: boolean };
}
/** Albums per week Lidarr may get by itself (as on the website). */
export const PER_WEEK_CHOICES = [3, 5, 10, 20, 30, 50];

export function discoveryApi(api: Api) {
  return {
    list: () => api.get<MusicDiscoveries>('/api/admin/music/discoveries'),
    send: (id: number) => api.post<MusicDiscovery>(`/api/admin/music/discoveries/${id}/send`),
    dismiss: (id: number) => api.post<MusicDiscovery>(`/api/admin/music/discoveries/${id}/dismiss`),
    run: () => api.post<{ found: number }>('/api/admin/music/discoveries/run'),
    settings: () => api.get<ListenBrainzConfig>('/api/admin/listenbrainz'),
    save: (body: { enabled: boolean; discover: 'off' | 'suggest' | 'auto'; perWeek: number }) => api.put<ListenBrainzConfig>('/api/admin/listenbrainz', body),
  };
}

/** The choices for "albums per week", with a saved number that is not one of them kept in its place. */
export function perWeekChoices(saved: number): number[] {
  return PER_WEEK_CHOICES.includes(saved) ? PER_WEEK_CHOICES : [...PER_WEEK_CHOICES, saved].sort((a, b) => a - b);
}

/** What a suggestion is called: the album, or the artist when no album was found. */
export function discoveryTitle(d: Pick<MusicDiscovery, 'title' | 'artist'>): string {
  return d.title ?? d.artist;
}
