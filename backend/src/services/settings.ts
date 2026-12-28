import { DEFAULT_TRANSCODING, type TranscodingSettings } from '../playback/transcode.js';
import type { AppliedQuality } from '../playback/quality.js';
import { eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { settings } from '../db/schema.js';
import { DEFAULT_DIRECT_TLS_PORT, type AppConfig } from '../config.js';

/** Which files the library clean-up suggests. Rules only suggest: nothing is deleted without review. */
export interface CleanupRules {
  /** Added more than `days` ago and never started by anyone. */
  unwatched: { enabled: boolean; days: number };
  /** Watched before, but nobody has played it for `days`. */
  stale: { enabled: boolean; days: number };
  /** Files larger than `gb` gigabytes. */
  large: { enabled: boolean; gb: number };
  /** Lower-quality extra versions of a movie or episode. */
  duplicates: { enabled: boolean };
  /** Unidentified titles and unreadable files. */
  missingInfo: { enabled: boolean };
}

export const DEFAULT_CLEANUP_RULES: CleanupRules = {
  unwatched: { enabled: true, days: 365 },
  stale: { enabled: false, days: 730 },
  large: { enabled: true, gb: 50 },
  duplicates: { enabled: true },
  missingInfo: { enabled: true },
};

/**
 * An administrator's own clean-up rule. Every condition that is set must hold (AND). A rule only
 * suggests, unless `action` is 'delete': then matching files are planned for deletion `graceDays`
 * later (they can be kept until then), and deleted only while the clean-up's "Allow deleting" is on.
 */
export interface CustomCleanupRule {
  id: string;
  name: string;
  enabled: boolean;
  /** null = every library. */
  libraryId: number | null;
  kind: 'all' | 'movie' | 'episode';
  /** 'nobody' = never started; 'someone' = finished by at least one user; 'everyone' = finished by every user who can see it. */
  watched: 'any' | 'nobody' | 'someone' | 'everyone';
  /** Added at least this many days ago. */
  addedDays: number | null;
  /** Nobody played it for at least this many days (a file never played counts from when it was added). */
  notPlayedDays: number | null;
  /** Larger than this many gigabytes. */
  minGb: number | null;
  action: 'suggest' | 'delete';
  graceDays: number;
}

export const NOTIFICATION_EVENTS = ['cleanupPlanned', 'cleanupDeleted', 'newMedia', 'scanFailed', 'backupFailed', 'newDevice', 'storageLow', 'inviteAccepted', 'segmentReport', 'requestNew'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

/** Messages for administrators: which events, and optionally a Discord channel (a webhook URL). */
export interface NotificationSettings {
  events: Record<NotificationEvent, boolean>;
  /** Discord webhook URL; empty = off. Only titles and reasons are sent, never paths or tokens. */
  discordWebhook: string;
  /** Language of the Discord messages (that of the administrator who set it up). */
  discordLanguage: 'en' | 'nl';
}

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  events: { cleanupPlanned: true, cleanupDeleted: true, newMedia: false, scanFailed: true, backupFailed: true, newDevice: false, storageLow: true, inviteAccepted: true, segmentReport: true, requestNew: true },
  discordWebhook: '',
  discordLanguage: 'en',
};

/** This server's registration with the Vidalune account service (only while linking is on). */
/** The server's name on the home network (pointing at its home address), as the account service last reported. */
export interface CloudHome {
  hostname: string;
  address: string | null;
  port: number;
  dnsReady: boolean;
}

export interface CloudLink {
  serverId: string;
  /** Proves to the account service that requests come from this server. */
  secret: string;
  /** The account it is linked to (email), as the service last reported. */
  account: string | null;
  /** Reachable through the Vidalune relay (opt-in, only while linked). */
  relay?: boolean;
  /** Its relay address (https://<name>.vidalune.com). */
  relayUrl?: string | null;
  /** The owner's Vidalune account has remote access (false: the relay needs a subscription). */
  relayAllowed?: boolean;
  /** The relay may connect: the owner, or someone who uses this server, has remote access. */
  relayUsable?: boolean;
  /** Direct HTTPS hostname and its DNS provisioning status from the account service. */
  directAccess?: { configured: boolean; hostname: string; publicIp: string | null; port: number; dnsReady: boolean; tlsReady: boolean; portOpen: boolean; checkedAt: number | null; url: string | null; localEndpoints?: { type: 'lan'; address: string; port: number; protocol: 'https' }[]; home?: CloudHome | null } | null;
  /** The local HTTPS listener has a valid certificate loaded. */
  directTlsReady?: boolean;
  /** That certificate also covers the home name (the server's name on the home network). */
  homeTlsReady?: boolean;
  /** Users here (their ids) whose own Vidalune account has remote access (a viewer subscription). */
  remoteUsers?: string[];
  /** When the account service last said so (remote access keeps working a while when it cannot be reached). */
  remoteConfirmedAt?: number;
  /** Metadata comes through vidalune.com (linked, and a TMDB key is set there), as the service last reported. */
  tmdb?: boolean;
  tvdb?: boolean;
}

export interface ServerSettings {
  serverName: string;
  serverUrl: string;
  tmdbViaVidalune: boolean;
  tvdbMode: 'off' | 'own' | 'vidalune';
  tvdbApiKey: string;
  tvdbPin: string;
  tmdbApiKey: string;
  tmdbLanguage: string;
  /** Include adult titles in TMDB searches. */
  includeAdult: boolean;
  /** Watch library folders and scan automatically when files change. */
  watchFolders: boolean;
  /** Internal: TMDB collections were looked up once for movies matched before collections existed. */
  collectionsBackfilled: boolean;
  /** Automatic database backups. */
  backupSchedule: 'daily' | 'weekly' | 'off';
  /** Local hour (0–23) after which the scheduled backup runs. */
  backupHour: number;
  backupKeepDaily: number;
  backupKeepWeekly: number;
  backupKeepMonthly: number;
  /** Look for new Vidalune versions (vidalune.com) at most once a day. */
  updateCheck: boolean;
  /** Minutes between scheduled scans (0 = off); null = SCAN_INTERVAL_MINUTES from the environment. */
  scanIntervalMinutes: number | null;
  /** Look for new and changed files shortly after Vidalune starts. */
  scanOnStartup: boolean;
  /** Scheduled scans wait while someone is watching (up to a few hours). */
  deferScansWhilePlaying: boolean;
  /** Look for intros and credits in the background (audio only; it waits while a scan runs or while people watch on a busy machine). */
  /** Maintenance window for heavy background work, local server time ("HH:MM"; may run past midnight). */
  maintenanceStart: string;
  maintenanceEnd: string;
  /** Background work may also run outside the window once the server has been quiet for a while. */
  maintenanceOutside: boolean;
  /** Extract embedded text subtitles ahead of time while the server is quiet. */
  subtitlePrefetch: boolean;
  /** Make the preview pictures of the seek bar ahead of time while the server is quiet. */
  thumbnails: boolean;
  segmentDetection: boolean;
  /** Also recognise end credits in the picture (keyframes of the last minutes, low resolution). */
  segmentVideo: boolean;
  /**
   * Send this server's intro/credits results to vidalune.com (on by default; a linked server only).
   * Off: nothing is sent, but corrections and what other servers agree on are still received.
   */
  shareDetection: boolean;
  setupGuide: SetupGuide;
  cleanupRules: CleanupRules;
  /** Library clean-up may delete files (off by default; the library must also be mounted writable). */
  cleanupDeletion: boolean;
  /** An administrator's own clean-up rules (on top of the built-in ones). */
  cleanupCustomRules: CustomCleanupRule[];
  notifications: NotificationSettings;
  /** OpenSubtitles.com API key; empty = searching subtitles online is off. */
  openSubtitlesApiKey: string;
  /** Optional OpenSubtitles account (more downloads per day than without one). */
  openSubtitlesUsername: string;
  openSubtitlesPassword: string;
  /** Linked to a Vidalune account (opt-in; null: never contacts the account service). */
  cloud: CloudLink | null;
  /** Networks that also count as home ("100.64.0.0/10"), on top of the private ranges. */
  homeNetworks: string[];
  /** Public TCP port the administrator forwards to the direct TLS listener. */
  directPublicPort: number;
  /** The server's address on the home network, set by hand ('': found automatically). */
  homeAddress: string;
  /** Internal: the private address someone last opened the web interface with at home. */
  homeAddressSeen: string;
  /** Seerr (optional): its address and API key; empty = not used. The key never leaves the server. */
  seerr: { url: string; apiKey: string };
  /** Sonarr/Radarr (optional): their API keys never leave the server. */
  /** `webUrl`: where a browser reaches it, when that differs from `url` (a container name in Docker). */
  sonarr: { url: string; apiKey: string; webUrl?: string };
  radarr: { url: string; apiKey: string; webUrl?: string };
  /** Bazarr (optional): viewers can ask it for a better subtitle; its key never leaves the server. */
  bazarr: { url: string; apiKey: string };
  /** Lidarr (optional): viewers can ask for albums; its key never leaves the server. */
  lidarr: LidarrSettings;
  /** MusicBrainz (optional, set up by the administrator): years, genres and covers of albums, asked by this server itself. */
  musicbrainz: MusicBrainzSettings;
  /** ListenBrainz: similar artists for the music radio and for discovering new music (optional). */
  listenbrainz: ListenBrainzSettings;
  /** Who handles requests: Seerr (as before) or Vidalune itself, straight to Sonarr/Radarr. */
  requests: RequestSettings;
  /** Converting video the device cannot play (opt-in). */
  transcoding: TranscodingSettings;
  /** How far ahead of the viewer pieces are made before FFmpeg rests (seconds of video). */
  aheadSeconds: number;
  /** "Automatic" quality away from home: the original, or at most this size (converted). */
  remoteQuality: AppliedQuality;
}

/** Where Radarr or Sonarr put what is requested: a quality profile and a root folder of theirs. */
export interface ArrTarget {
  qualityProfileId: number | null;
  rootFolder: string;
}

export interface LidarrSettings {
  url: string;
  apiKey: string;
  /** Where Lidarr puts what is asked for: a quality profile, a metadata profile and a root folder of its own. */
  qualityProfileId: number | null;
  metadataProfileId: number | null;
  rootFolder: string;
}

export interface MusicBrainzSettings {
  enabled: boolean;
  /** An e-mail address or web address MusicBrainz can reach the administrator at (their rules ask for one). */
  contact: string;
  /** https://musicbrainz.org, or the administrator's own copy of it. */
  url: string;
  /** Fetch a cover from the Cover Art Archive for albums without a picture of their own. */
  covers: boolean;
}

export const MUSICBRAINZ_URL = 'https://musicbrainz.org';

export interface ListenBrainzSettings {
  /** Ask ListenBrainz (from this server) which artists are like the ones here. */
  enabled: boolean;
  /**
   * New music by similar artists: 'off', 'suggest' (administrators choose what goes to Lidarr) or
   * 'auto' (sent to Lidarr straight away, at most `perWeek` albums a week).
   */
  discover: 'off' | 'suggest' | 'auto';
  perWeek: number;
}

export interface RequestSettings {
  /** 'seerr': requests go to Seerr. 'vidalune': Vidalune keeps them and sends approved ones to Sonarr/Radarr. */
  via: 'seerr' | 'vidalune';
  /** Requests of everyone are approved straight away (an administrator's always are). */
  autoApprove: boolean;
  radarr: ArrTarget;
  sonarr: ArrTarget;
}

/**
 * A new server starts with Vidalune taking requests (it falls back to Seerr until Radarr or Sonarr has a
 * profile and folder). Servers from before 0.20.27 keep Seerr: migration 0038 saved that for them.
 */
export const DEFAULT_REQUESTS: RequestSettings = {
  via: 'vidalune',
  autoApprove: false,
  radarr: { qualityProfileId: null, rootFolder: '' },
  sonarr: { qualityProfileId: null, rootFolder: '' },
};

/** Where the administrator is in Quick Setup (Admin → Quick Setup). */
export interface SetupGuide {
  /** Not finished yet: the dashboard offers to go on. Only a new installation starts open. */
  open: boolean;
  step: SetupStep;
  /** Watch history was brought from another server during Quick Setup. */
  history: boolean;
}

export const SETUP_STEPS = ['libraries', 'account', 'remote', 'services', 'history', 'overview'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** Servers from before 0.20.65 are already set up: nothing asks them to start over. */
export const DEFAULT_SETUP_GUIDE: SetupGuide = { open: false, step: 'libraries', history: false };

const DEFAULTS: ServerSettings = {
  setupGuide: DEFAULT_SETUP_GUIDE,
  serverName: 'Vidalune',
  serverUrl: '',
  tmdbViaVidalune: false,
  tvdbMode: 'off',
  tvdbApiKey: '',
  tvdbPin: '',
  tmdbApiKey: '',
  tmdbLanguage: '',
  includeAdult: false,
  watchFolders: true,
  collectionsBackfilled: false,
  backupSchedule: 'daily',
  backupHour: 3,
  backupKeepDaily: 7,
  backupKeepWeekly: 4,
  backupKeepMonthly: 3,
  updateCheck: true,
  scanIntervalMinutes: null,
  scanOnStartup: false,
  deferScansWhilePlaying: true,
  segmentDetection: true,
  subtitlePrefetch: true,
  thumbnails: true,
  maintenanceStart: '02:00',
  maintenanceEnd: '06:00',
  maintenanceOutside: true,
  segmentVideo: true,
  shareDetection: true,
  cleanupRules: DEFAULT_CLEANUP_RULES,
  cleanupDeletion: false,
  cleanupCustomRules: [],
  notifications: DEFAULT_NOTIFICATIONS,
  openSubtitlesApiKey: '',
  openSubtitlesUsername: '',
  openSubtitlesPassword: '',
  cloud: null,
  homeNetworks: [],
  directPublicPort: DEFAULT_DIRECT_TLS_PORT,
  homeAddress: '',
  homeAddressSeen: '',
  seerr: { url: '', apiKey: '' },
  sonarr: { url: '', apiKey: '' },
  radarr: { url: '', apiKey: '' },
  bazarr: { url: '', apiKey: '' },
  lidarr: { url: '', apiKey: '', qualityProfileId: null, metadataProfileId: null, rootFolder: '' },
  musicbrainz: { enabled: false, contact: '', url: MUSICBRAINZ_URL, covers: true },
  listenbrainz: { enabled: false, discover: 'auto', perWeek: 10 },
  requests: DEFAULT_REQUESTS,
  transcoding: DEFAULT_TRANSCODING,
  aheadSeconds: 120,
  remoteQuality: 'original',
};

export class SettingsService {
  private cache: ServerSettings | null = null;

  constructor(
    private readonly db: DB,
    private readonly config: AppConfig,
  ) {}

  private load(): ServerSettings {
    if (this.cache) return this.cache;
    const rows = this.db.select().from(settings).all();
    const result: ServerSettings = { ...DEFAULTS, directPublicPort: this.config.directTlsPort };
    const hasDirectPublicPort = rows.some((row) => row.key === 'directPublicPort');
    for (const row of rows) {
      if (row.key === 'upnp') {
        if (!hasDirectPublicPort) {
          try {
            const legacy = JSON.parse(row.value) as { externalPort?: unknown };
            if (typeof legacy.externalPort === 'number' && Number.isInteger(legacy.externalPort) && legacy.externalPort >= 1024 && legacy.externalPort <= 65535) {
              result.directPublicPort = legacy.externalPort;
            }
          } catch {
            /* ignore a corrupt legacy UPnP setting */
          }
        }
        continue;
      }
      if (row.key in result) {
        try {
          (result as unknown as Record<string, unknown>)[row.key] = JSON.parse(row.value);
        } catch {
          /* ignore corrupt value, keep default */
        }
      }
    }
    // The default name before the rename: a server nobody named shows the new name.
    if (result.serverName === 'Velyx') result.serverName = DEFAULTS.serverName;
    this.cache = result;
    return result;
  }

  get(): ServerSettings {
    return { ...this.load() };
  }

  update(patch: Partial<ServerSettings>): ServerSettings {
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in DEFAULTS) || value === undefined) continue;
      const json = JSON.stringify(value);
      this.db
        .insert(settings)
        .values({ key, value: json })
        .onConflictDoUpdate({ target: settings.key, set: { value: json } })
        .run();
    }
    this.cache = null;
    return this.get();
  }

  delete(key: keyof ServerSettings): void {
    this.db.delete(settings).where(eq(settings.key, key)).run();
    this.cache = null;
  }

  /** Effective TMDB key: the one saved in the admin UI wins, otherwise the environment variable. */
  tmdbKey(): string {
    return this.load().tmdbViaVidalune ? '' : this.localTmdbKey();
  }

  localTmdbKey(): string {
    return this.load().tmdbApiKey || this.config.tmdbApiKey;
  }

  tmdbKeySource(): 'settings' | 'environment' | 'none' {
    if (this.load().tmdbViaVidalune) return 'none';
    if (this.load().tmdbApiKey) return 'settings';
    if (this.config.tmdbApiKey) return 'environment';
    return 'none';
  }

  tmdbLanguage(): string {
    return this.load().tmdbLanguage || this.config.tmdbLanguage;
  }

  serverName(): string {
    return this.load().serverName || 'Vidalune';
  }

  /** Effective minutes between scheduled scans: the admin setting, else the environment. */
  scanIntervalMinutes(): number {
    return this.load().scanIntervalMinutes ?? this.config.scanIntervalMinutes;
  }

  serverUrl(): string {
    return this.load().serverUrl || this.config.serverUrl;
  }
}
