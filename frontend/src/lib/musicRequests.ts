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
  return !result.here && (result.requested === null || result.requested === 'failed');
}

/** The one line under a request: its state, or how far Lidarr is. */
export function requestTone(state: MusicRequestState): 'ok' | 'wait' | 'bad' {
  return state === 'available' ? 'ok' : state === 'declined' || state === 'failed' ? 'bad' : 'wait';
}
