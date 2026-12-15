import { api, qs } from './api';
import type { Download } from './download';

export type MusicRequestState = 'pending' | 'approved' | 'available' | 'declined' | 'failed';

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
  return items.some((r) => r.state === 'pending' || r.state === 'approved');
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
