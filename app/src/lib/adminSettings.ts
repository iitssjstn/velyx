/**
 * Logic for the settings pages in the Admin tab (Playback, Integrations, Maintenance, Server, Vidalune
 * account): which fields changed, checks before saving, and which text to show. No React Native here.
 */

/** The server settings the phone pages edit (part of `GET /api/admin/settings`). */
export interface ServerSettings {
  serverName: string;
  updateCheck: boolean;
  version: string;
  mediaRoots: string[];
  segmentDetection: boolean;
  segmentVideo: boolean;
  shareDetection: boolean;
  subtitlePrefetch: boolean;
  subtitlePrefetchStatus: { enabled: boolean; pending: number; running: boolean; waitingFor: 'off' | 'playback' | 'scan' | 'window' | 'quiet' | 'other' | null };
  /** Preview pictures for the seek bar, made ahead of time (an older server has none). */
  thumbnails?: boolean;
  thumbnailsStatus?: { enabled: boolean; pending: number; running: boolean; waitingFor: 'off' | 'playback' | 'scan' | 'window' | 'quiet' | 'other' | null };
  maintenanceStart: string;
  maintenanceEnd: string;
  maintenanceOutside: boolean;
  aheadSeconds: number;
  /** "Automatic" quality away from home: the original, or at most this size (older servers leave it out). */
  remoteQuality?: 'original' | '1080p' | '720p' | '480p';
  serverTime: string;
  serverTimeZone: string;
}

export type Encoder = 'software' | 'vaapi' | 'nvenc';
export const ENCODERS: Encoder[] = ['nvenc', 'vaapi', 'software'];

export interface TranscodingState {
  settings: { enabled: boolean; encoder: 'auto' | Encoder; maxStreams: number | null };
  support: { software: boolean; vaapi: string | null; nvenc: boolean; noKeyframes?: Encoder[]; toneMap?: boolean; checkedAt: number } | null;
  inUse: Encoder | null;
  active: number;
}

export interface ServiceConfig {
  url: string;
  hasKey: boolean;
  version?: string | null;
  /** Sonarr and Radarr: where a browser reaches it, when that differs from `url`. */
  webUrl?: string;
  /** Sonarr and Radarr: where the server says Open goes; null when it cannot tell (a container name). */
  opensAt?: string | null;
}

export interface ArrItem {
  id: number;
  title: string;
  year: number | null;
  monitored: boolean;
  status: string | null;
}

export interface CloudStatus {
  enabled: boolean;
  account: string | null;
  code: { code: string; expiresAt: number; linkUrl: string } | null;
  serviceUrl: string;
  relay: { enabled: boolean; url: string | null; connected: boolean; error: 'refused' | 'subscription' | 'unreachable' | 'closed' | null; allowed: boolean };
  directAccess?: {
    configured: boolean; hostname: string; port: number; dnsReady: boolean; tlsReady: boolean; portOpen: boolean; url: string | null;
    /** The server's own name on the home network (its home address, with a certificate). */
    home?: { dnsReady: boolean; tlsReady: boolean; url: string | null } | null;
  } | null;
  /** The server's address on the home network, and how it was found (null: not found yet). */
  homeAddress?: { address: string; source: 'manual' | 'network' | 'browser' } | null;
  remoteAccess: boolean;
  homeNetworks: string[];
}

export interface DirectPortStatus {
  publicPort: number;
  internalPort: number;
}

/** The fields of `form` that differ from `saved` (what a panel sends; nothing else). */
export function changedFields<T extends object>(saved: T, form: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(form) as (keyof T)[]) {
    if (form[key] !== saved[key]) out[key] = form[key];
  }
  return out;
}

export function hasChanges(changes: object): boolean {
  return Object.keys(changes).length > 0;
}

/** "02:00": hours and minutes, as the server accepts for the maintenance window. */
export function isTimeOfDay(text: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

/** "2:5" or "0230" typed on a phone keyboard → "02:05" / "02:30"; anything else stays as typed. */
export function normalizeTime(text: string): string {
  const s = text.trim().replace('.', ':');
  const parts = /^(\d{1,2}):(\d{1,2})$/.exec(s) ?? /^(\d{2})(\d{2})$/.exec(s);
  if (!parts) return s;
  return `${parts[1].padStart(2, '0')}:${parts[2].padStart(2, '0')}`;
}

/** A whole number from min to max, or null when it is not one. */
export function wholeNumberIn(text: string, min: number, max: number): number | null {
  const s = text.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

/** The "at most at once" field of video conversion: empty = no limit (null), else 1 to 100. */
export function streamLimit(text: string): { ok: true; value: number | null } | { ok: false } {
  if (!text.trim()) return { ok: true, value: null };
  const n = wholeNumberIn(text, 1, 100);
  return n === null ? { ok: false } : { ok: true, value: n };
}

/** Status line of video conversion. */
export function transcodingStatus(d: TranscodingState): { key: 'off' | 'onWith' | 'noEncoder'; encoder?: Encoder; active: number } {
  if (!d.settings.enabled) return { key: 'off', active: 0 };
  if (!d.inUse) return { key: 'noEncoder', active: 0 };
  return { key: 'onWith', encoder: d.inUse, active: d.active };
}

/** What the last hardware check found for one encoder (null: not checked yet). */
export function encoderNote(support: TranscodingState['support'], e: Encoder): 'works' | 'noKeyframes' | 'notFound' | null {
  if (!support) return null;
  const works = e === 'software' ? support.software : e === 'vaapi' ? !!support.vaapi : support.nvenc;
  if (works) return 'works';
  return support.noKeyframes?.includes(e) ? 'noKeyframes' : 'notFound';
}

/** The body to save Seerr, Sonarr or Radarr: the key only when one is typed (an empty field keeps the saved one). */
export function serviceBody(url: string, apiKey: string): { url: string; apiKey?: string } {
  const key = apiKey.trim();
  return { url: url.trim(), ...(key ? { apiKey: key } : {}) };
}

/** The body to save Sonarr or Radarr: as `serviceBody`, plus the address a browser uses (empty: the same one). */
export function arrBody(url: string, apiKey: string, webUrl: string): { url: string; apiKey?: string; webUrl: string } {
  return { ...serviceBody(url, apiKey), webUrl: webUrl.trim() };
}

/** Where Open goes: what the server says, else the browser address when one is set; null: no button. */
export function arrOpensAt(config: { url: string; webUrl?: string; opensAt?: string | null }): string | null {
  if (config.opensAt !== undefined) return config.opensAt;
  return config.webUrl || config.url || null;
}

/** Saving needs an address, and a key unless one is saved already. */
export function canSaveService(url: string, apiKey: string, hasKey: boolean): boolean {
  return url.trim().length > 0 && (hasKey || apiKey.trim().length > 0);
}

export function filterItems(items: ArrItem[], filter: string): ArrItem[] {
  const f = filter.trim().toLocaleLowerCase();
  return f ? items.filter((i) => i.title.toLocaleLowerCase().includes(f)) : items;
}

/** "One per line" (or separated by commas or spaces), as the website reads home networks. */
export function parseNetworks(text: string): string[] {
  return text.split(/[\s,]+/).map((n) => n.trim()).filter(Boolean);
}

/** A public port from 1024 to 65535 (as the server accepts), or null. */
export function publicPort(text: string): number | null {
  return wholeNumberIn(text, 1024, 65535);
}

/** The one step that is still missing for the direct connection (null: ready). */
export function directStep(a: NonNullable<CloudStatus['directAccess']>): 'notConfigured' | 'dns' | 'tls' | 'port' | null {
  if (!a.configured) return 'notConfigured';
  if (!a.dnsReady) return 'dns';
  if (!a.tlsReady) return 'tls';
  if (!a.portOpen) return 'port';
  return null;
}

/** A home address the server accepts: a private IPv4 address of a home network (10/8, 172.16/12, 192.168/16), or '' for automatic. */
export function homeAddressInput(text: string): string | null {
  const a = text.trim();
  if (a === '') return '';
  const parts = a.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return null;
  const [first, second] = parts.map(Number);
  return first === 10 || (first === 172 && second! >= 16 && second! <= 31) || (first === 192 && second === 168) ? a : null;
}

/** What the home address line says: not found, being set up, waiting for its certificate, or in use. */
export function homeLine(s: Pick<CloudStatus, 'account' | 'homeAddress' | 'directAccess'>): 'notFound' | 'waiting' | 'certificate' | 'ready' | null {
  if (!s.homeAddress) return 'notFound';
  if (!s.account) return null;
  const home = s.directAccess?.home;
  if (home?.url) return 'ready';
  return home?.dnsReady ? 'certificate' : 'waiting';
}

/** The relay's state line, while it is on. */
export function relayLine(r: CloudStatus['relay']): 'connected' | 'connecting' | 'refused' | 'subscription' | 'unreachable' | 'closed' {
  if (r.connected) return 'connected';
  return r.error ?? 'connecting';
}

/** Which "files still to do" line to show under Prepare files (null: none). */
export function prefetchLine(s: Pick<ServerSettings, 'subtitlePrefetch' | 'subtitlePrefetchStatus'>): { key: 'done' | 'one' | 'other'; count: number; waitsForWindow: boolean } | null {
  if (!s.subtitlePrefetch) return null;
  const n = s.subtitlePrefetchStatus.pending;
  return { key: n === 0 ? 'done' : n === 1 ? 'one' : 'other', count: n, waitsForWindow: n > 0 && s.subtitlePrefetchStatus.waitingFor === 'window' };
}

/** Which "files still to do" line to show under Make preview pictures (null: none, or a server without them). */
export function thumbnailsLine(s: Pick<ServerSettings, 'thumbnails' | 'thumbnailsStatus'>): { key: 'done' | 'one' | 'other'; count: number; waitsForWindow: boolean } | null {
  if (!s.thumbnails || !s.thumbnailsStatus) return null;
  const n = s.thumbnailsStatus.pending;
  return { key: n === 0 ? 'done' : n === 1 ? 'one' : 'other', count: n, waitsForWindow: n > 0 && s.thumbnailsStatus.waitingFor === 'window' };
}

/** Where Radarr or Sonarr put what Vidalune sends them. */
export interface RequestTarget {
  qualityProfileId: number | null;
  rootFolder: string;
}

/** Admin → Integrations: who handles requests (GET /api/admin/requests). */
export interface RequestSettings {
  via: 'seerr' | 'vidalune';
  autoApprove: boolean;
  radarr: RequestTarget & { connected: boolean; ready: boolean };
  sonarr: RequestTarget & { connected: boolean; ready: boolean };
  seerr: boolean;
  catalog: boolean;
  imported?: number;
}

export type RequestForm = Pick<RequestSettings, 'via' | 'autoApprove'> & { radarr: RequestTarget; sonarr: RequestTarget };

/** The form as it is saved now (only what the server takes). */
export function requestForm(s: RequestSettings): RequestForm {
  const target = (t: RequestTarget): RequestTarget => ({ qualityProfileId: t.qualityProfileId, rootFolder: t.rootFolder });
  return { via: s.via, autoApprove: s.autoApprove, radarr: target(s.radarr), sonarr: target(s.sonarr) };
}

/** Vidalune can only be chosen with a profile and folder for Radarr or Sonarr (connected). */
export function canSaveRequests(f: RequestForm, s: Pick<RequestSettings, 'radarr' | 'sonarr'>): boolean {
  if (f.via === 'seerr') return true;
  const ready = (k: 'radarr' | 'sonarr') => s[k].connected && !!f[k].qualityProfileId && !!f[k].rootFolder;
  return ready('radarr') || ready('sonarr');
}
