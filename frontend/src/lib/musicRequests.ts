import { api, qs } from './api';
import type { Download } from './download';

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

export const musicRequestsApi = {
  status: () => api.get<MusicRequestStatus>('/api/music/requests/status'),
  search: (q: string) => api.get<{ results: MusicRequestResult[] }>(`/api/music/requests/search${qs({ q })}`),
  list: () => api.get<{ items: MusicRequest[] }>('/api/music/requests'),
  ask: (mbid: string) => api.post<MusicRequest>('/api/music/requests', { mbid }),
  cancel: (id: number) => api.del<{ ok: boolean }>(`/api/music/requests/${id}`),
  approve: (id: number) => api.post<MusicRequest>(`/api/admin/music/requests/${id}/approve`),
  decline: (id: number, reason: string) => api.post<MusicRequest>(`/api/admin/music/requests/${id}/decline`, reason.trim() ? { reason: reason.trim() } : {}),
};

/** Whether a request is still going somewhere (so its list asks again in a while). */
export function stillOpen(items: MusicRequest[]): boolean {
  return items.some((r) => r.state === 'pending' || r.state === 'approved' || r.state === 'waiting');
}

/** What a search result offers: nothing to do when it is here or asked for (a failed request may be asked again). */
export function canAsk(result: MusicRequestResult): boolean {
  return resultMark(result) === null;
}

/** The one line under a request: its state, or how far Lidarr is. */
export function requestTone(state: MusicRequestState): 'ok' | 'wait' | 'bad' {
  return state === 'available' ? 'ok' : state === 'declined' || state === 'failed' ? 'bad' : 'wait';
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
/** What the last round of looking for new music did, and why it found or sent nothing. */
export interface DiscoveryRound {
  at: number;
  seeds: number;
  found: number;
  sent: number;
  note: 'no-seeds' | 'full' | 'week-limit' | 'nothing-new' | 'lidarr' | null;
}
export interface MusicDiscoveries {
  active: boolean;
  discover: 'off' | 'suggest' | 'auto';
  perWeek: number;
  sentThisWeek: number;
  lastRound?: DiscoveryRound | null;
  items: MusicDiscovery[];
}

/** The line under "New music": what the last round did (key and values for the text), or null before the first. */
export function roundLine(round: DiscoveryRound | null | undefined): { key: string; vars: Record<string, string | number> } | null {
  if (!round) return null;
  const time = new Date(round.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (round.note) return { key: `musicConnections.round.${round.note}`, vars: { time } };
  return { key: 'musicConnections.round.done', vars: { time, found: round.found, sent: round.sent } };
}
export interface ListenBrainzConfig {
  enabled: boolean;
  discover: 'off' | 'suggest' | 'auto';
  perWeek: number;
  status: { artists: number; similar: number; error: string | null; sentThisWeek: number; lidarr: boolean };
}

export const discoveryApi = {
  list: () => api.get<MusicDiscoveries>('/api/admin/music/discoveries'),
  send: (id: number) => api.post<MusicDiscovery>(`/api/admin/music/discoveries/${id}/send`),
  dismiss: (id: number) => api.post<MusicDiscovery>(`/api/admin/music/discoveries/${id}/dismiss`),
  run: () => api.post<{ found: number }>('/api/admin/music/discoveries/run'),
  settings: () => api.get<ListenBrainzConfig>('/api/admin/listenbrainz'),
  save: (body: { enabled: boolean; discover: 'off' | 'suggest' | 'auto'; perWeek: number }) => api.put<ListenBrainzConfig>('/api/admin/listenbrainz', body),
};

/** The limits an administrator can choose per week. */
export const PER_WEEK_CHOICES = [3, 5, 10, 20, 30, 50];
