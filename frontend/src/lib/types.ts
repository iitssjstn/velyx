import type { AppliedQuality, QualityInfo } from './quality';
import type { EpisodeSegments } from './player';
export type Role = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  displayName: string | null;
  role: Role;
  avatarUrl: string | null;
  /** Interface language (en, nl). */
  language: string;
  /** Who is watching on this account (from /api/auth/me). */
  profile?: Profile | null;
}

/** A profile of an account: its own progress, lists and preferences. */
export interface Profile {
  id: number;
  name: string;
  color: string;
  /** A kids profile: titles rated for this age or younger. */
  maxAge: number | null;
  hasPin: boolean;
  main: boolean;
  avatarUrl: string | null;
  /** How many profiles the account has (only on the current one). */
  count?: number;
}

export interface ProfileList {
  current: number;
  canManage: boolean;
  max: number;
  colors: string[];
  ages: number[];
  profiles: Profile[];
  /** Profiles a kids profile could switch to (fewer limits, no PIN). */
  needPin?: number[];
}

export interface ServerInfo {
  /** Which server this is, the same at every address (not from servers before 0.20.59). */
  id?: string;
  name: string;
  product: string;
  tagline: string;
  version: string;
  setupRequired: boolean;
  /** Setting up from here needs the setup code from the server's log (not from the home network). */
  setupCodeNeeded?: boolean;
  /** Linked to a Vidalune account: where its users find all their servers. */
  vidalune?: { appUrl: string } | null;
}

export interface Progress {
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt?: number;
}

export interface MovieCard {
  type: 'movie';
  id: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  runtime: number | null;
  overview: string | null;
  /** Up to two genres. */
  genres: string[];
  addedAt: number;
  progress: Progress | null;
  favorite: boolean;
}

export interface ShowCard {
  type: 'show';
  id: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  overview: string | null;
  genres: string[];
  addedAt: number;
  /** When the series itself came (older servers: missing). */
  showAddedAt?: number;
  /** When the next episode airs (YYYY-MM-DD); null or missing when none is planned. */
  nextAirDate?: string | null;
  /** The next episode to air, with its number and title (from TMDB). */
  nextEpisode?: { seasonNumber: number; episodeNumber: number; title: string | null; airDate: string | null } | null;
  seasonCount: number;
  episodeCount: number;
  watchedCount: number;
  favorite: boolean;
}

export type Card = MovieCard | ShowCard;

export interface CollectionRef {
  id: number;
  name: string;
  kind: 'auto' | 'manual';
}

export interface CollectionSummary extends CollectionRef {
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  itemCount: number;
}

export interface SmartCollection {
  key: string;
  id: number | null;
  name: string;
  kind: 'movies' | 'shows';
  query: Record<string, string>;
  custom: boolean;
  count: number;
  posterPath: string | null;
  backdropPath: string | null;
}

export interface CollectionDetail extends CollectionSummary {
  items: Card[];
}

export interface ContinueItem {
  type: 'movie' | 'episode';
  id: number;
  title: string;
  subtitle: string | null;
  imagePath: string | null;
  posterPath: string | null;
  showId: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeTitle: string | null;
  /** The next episode of a show (not started yet). */
  upNext: boolean;
  progress: { positionSec: number; durationSec: number } | null;
  /** 0–100. */
  percent: number;
  updatedAt: number;
}

export interface HomeData {
  hero: ContinueItem | null;
  continueWatching: ContinueItem[];
  recentlyAdded: Card[];
  recentlyWatched: Card[];
  movies: MovieCard[];
  shows: ShowCard[];
  favorites: Card[];
  watchlist: Card[];
  counts: { movies: number; shows: number; libraries: number };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Genre {
  id: number;
  name: string;
  count: number;
}

export interface Person {
  id: number;
  /** TMDB id: opens the person page. */
  tmdbId?: number | null;
  name: string;
  profilePath: string | null;
  role: string | null;
}

export interface AudioTrack {
  index: number;
  codec: string | null;
  language: string | null;
  languageName: string | null;
  channels: number | null;
  channelLayout: string | null;
  title: string | null;
  isDefault: boolean;
}

export interface EmbeddedSubtitle {
  index: number;
  codec: string | null;
  language: string | null;
  languageName: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
  textBased: boolean;
}

export interface MediaFileInfo {
  id: number;
  fileName: string;
  size: number;
  container: string | null;
  durationSec: number | null;
  bitrate: number | null;
  videoCodec: string | null;
  videoProfile: string | null;
  videoBitDepth: number | null;
  videoRange: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  audioCodec: string | null;
  audioChannels: number | null;
  audioTracks: AudioTrack[];
  embeddedSubtitles: EmbeddedSubtitle[];
  externalSubtitles: { id: number; language: string | null; label: string; format: string; forced: boolean }[];
  probeError: string | null;
}

export interface MatchInfo {
  status: 'pending' | 'matched' | 'unmatched' | 'manual';
  confidence: number | null;
  parsedTitle: string;
  parsedYear: number | null;
}

/** A file as it was before it was replaced. */
export interface FileSnapshot {
  name: string;
  size: number;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  videoRange: string | null;
  audioCodec: string | null;
  audioChannels: number | null;
  source: string | null;
}

export interface Replacement {
  previous: FileSnapshot;
  current: FileSnapshot;
  at: number;
}

export interface MovieDetail {
  id: number;
  type: 'movie';
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  tagline: string | null;
  runtime: number | null;
  releaseDate: string | null;
  rating: number | null;
  /** Age the rating means (0 = all ages); absent from older servers. */
  minAge?: number | null;
  certification?: string | null;
  voteCount: number | null;
  director: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbId: number | null;
  imdbId: string | null;
  libraryName: string | null;
  match: MatchInfo;
  genres: { id: number; name: string }[];
  cast: Person[];
  crew: Person[];
  files: MediaFileInfo[];
  progress: Progress | null;
  favorite: boolean;
  watchlist: boolean;
  collections: CollectionRef[];
  /** Earlier files (upgrades), newest first. */
  replacements: Replacement[];
  /** The detected credits ("Skip credits"); a movie has no recap or intro. */
  segments?: EpisodeSegments | null;
}

export interface SeasonSummary {
  /** Null for a season that is not on the server yet (only announced by TMDB). */
  id: number | null;
  /** Only known from TMDB: nothing of it is here. */
  announced?: boolean;
  /** Episodes TMDB lists that are not here (yet). */
  missingCount?: number;
  /** Episodes here plus the missing ones. */
  totalCount?: number;
  seasonNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  posterPath: string | null;
  episodeCount: number;
  watchedCount: number;
  /** 0–100. */
  percentWatched: number;
}

export interface ShowDetail {
  id: number;
  type: 'show';
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  firstAirDate: string | null;
  status: string | null;
  /** When the next episode airs (YYYY-MM-DD); null or missing when none is planned. */
  nextAirDate?: string | null;
  /** The next episode to air, with its number and title (from TMDB). */
  nextEpisode?: { seasonNumber: number; episodeNumber: number; title: string | null; airDate: string | null } | null;
  network: string | null;
  rating: number | null;
  minAge?: number | null;
  certification?: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbId: number | null;
  imdbId: string | null;
  match: MatchInfo;
  genres: { id: number; name: string }[];
  cast: Person[];
  crew: Person[];
  seasons: SeasonSummary[];
  episodeCount: number;
  watchedCount: number;
  /** 0–100. */
  percentWatched: number;
  /** The episode to continue with: in progress, else the one after the last watched. */
  upNext: { id: number; seasonNumber: number; episodeNumber: number; title: string | null; stillPath?: string | null; durationSec?: number | null; progress: Progress | null } | null;
  favorite: boolean;
  watchlist: boolean;
  collections: CollectionRef[];
}

export interface EpisodeSummary {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  rating: number | null;
  stillPath: string | null;
  fileId: number | null;
  files: { id: number; height: number | null; size: number }[];
  durationSec: number | null;
  width?: number | null;
  height: number | null;
  progress: Progress | null;
  /** Every file is empty or damaged: it cannot play. */
  unreadable?: boolean;
}

/** An episode TMDB has that is not on the server: announced, or aired and not fetched yet. */
export interface UpcomingEpisode {
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
}

export interface SeasonDetail {
  /** Null for a season that is only announced. */
  id: number | null;
  seasonNumber: number;
  name: string | null;
  overview: string | null;
  posterPath: string | null;
  episodes: EpisodeSummary[];
  /** Episodes of this season that are not here (yet), in order. */
  upcoming?: UpcomingEpisode[];
}

export interface EpisodeDetail {
  id: number;
  type: 'episode';
  showId: number;
  showTitle: string;
  showPosterPath: string | null;
  showBackdropPath: string | null;
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  rating: number | null;
  stillPath: string | null;
  files: MediaFileInfo[];
  progress: Progress | null;
  next: { id: number; seasonNumber: number; episodeNumber: number; title: string | null; stillPath: string | null; overview: string | null; runtime: number | null; durationSec: number | null } | null;
  previous: { id: number; seasonNumber: number; episodeNumber: number; title: string | null } | null;
  replacements: Replacement[];
  /** Detected (or manually set) intro and credits; null when unknown. */
  segments?: EpisodeSegments | null;
}

export interface SubtitleOption {
  key: string;
  kind: 'external' | 'embedded' | 'online';
  label: string;
  language: string | null;
  /** The language's English name, as the server knows it. */
  languageName?: string | null;
  /** Track title ("SDH", "Commentary"), when there is one. */
  title?: string | null;
  forced: boolean;
  isDefault: boolean;
  url: string;
  /** Fetched online: whether this viewer may remove it again. */
  removable?: boolean;
  /** The saved sync correction in seconds (positive: later). */
  delay?: number;
  /** Where a new correction is saved. */
  delayUrl?: string;
}

/** A subtitle found at OpenSubtitles for one media file. */
export interface OnlineSubtitleResult {
  fileId: number;
  language: string;
  release: string;
  hearingImpaired: boolean;
  forced: boolean;
  downloads: number;
  hashMatch: boolean;
  machineTranslated: boolean;
  trusted: boolean;
  /** Already fetched: the subtitle as the player offers it. */
  fetched: SubtitleOption | null;
}

export interface PlaybackDecision {
  engine: 'direct' | 'remux' | string;
  streamUrl: string;
  optimized?: { id: number; profile: 'compat-720p' | 'compat-1080p' };
  compatible: boolean | 'unknown';
  reasons: string[];
  /** 'range' = browser seeks itself; 'restart' = live stream, request again with &start= to seek. */
  seek: 'range' | 'restart';
  audioIndex: number | null;
  note: string | null;
  durationSec: number | null;
  mode: PlaybackMode;
  /** The same in short pieces (HLS): seeking loads another piece instead of a new stream. */
  hlsUrl?: string;
}

export type PlaybackMode = 'direct' | 'remux' | 'transcode' | 'unsupported';

/** Why and how a file plays (or does not) on this device; see backend playback/compatibility.ts. */
export interface PlaybackAnalysis {
  mode: PlaybackMode;
  browser: string | null;
  video: { codec: string | null; label: string; width: number | null; height: number | null; bitDepth: number | null; range: string | null; action: 'direct' | 'copy' | 'transcode' | 'unsupported' };
  audio: { codec: string | null; label: string; channels: number | null; action: 'direct' | 'copy' | 'convert' | 'none'; target: string | null };
  container: { name: string | null; action: 'direct' | 'remux' };
  /** Overall bitrate in bits per second. */
  bitrate?: number | null;
  problems: string[];
  warnings: string[];
  transcodeRequired: boolean;
  serverTranscoding: boolean;
  serverLoad: 'none' | 'low' | 'high';
  /** "Chrome on Windows"; null when unknown. */
  device: string | null;
  /** reported = the device listed its formats; profile/assumed = Vidalune estimated them. */
  confidence: 'reported' | 'profile' | 'assumed';
  components: Record<'video' | 'audio' | 'container', { status: ComponentStatus; note: string }>;
  summary: string[];
  /** Embedded subtitle formats: text ones can be shown, image ones (PGS/VobSub) cannot. */
  subtitles?: { text: string[]; image: string[] };
}

export type ComponentStatus = 'ok' | 'warn' | 'fail' | 'unknown';

export interface DeviceFormat {
  key: string;
  kind: 'video' | 'audio' | 'container' | 'display';
  label: string;
  support: 'yes' | 'no' | 'converted' | 'depends';
  note: string | null;
}

export interface DeviceReport {
  device: string;
  family: string;
  confidence: 'reported' | 'profile' | 'assumed';
  formats: DeviceFormat[];
}

export interface SessionInfo {
  id: string;
  /** 'app': the Vidalune app (named by deviceName), 'web': a browser. */
  client: 'web' | 'app';
  deviceName: string | null;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  userAgent: string | null;
  device: string;
  ip: string | null;
  current: boolean;
}

export interface AuditEntry {
  id: number;
  at: number;
  actorId: number | null;
  actorName: string | null;
  action: string;
  target: string | null;
  detail: string | null;
  ip: string | null;
}

export interface BackupFile {
  name: string;
  kind: 'auto' | 'manual' | 'archive' | 'pre-migration' | 'pre-restore';
  size: number;
  createdAt: number;
}

export interface BackupOverview {
  backups: BackupFile[];
  schedule: { schedule: 'daily' | 'weekly' | 'off'; hour: number; keepDaily: number; keepWeekly: number; keepMonthly: number };
  nextDue: number | null;
  pendingRestore: { source: string; requestedBy: string; requestedAt: number } | null;
  folder: string;
}

export interface BackupVerification {
  ok: boolean;
  errors: string[];
  info: { size: number; migrations: number | null; users: number | null; movies: number | null; shows: number | null } | null;
}

export interface PlaybackInfo {
  decision: PlaybackDecision;
  analysis: PlaybackAnalysis;
  file: MediaFileInfo;
  subtitles: SubtitleOption[];
  /** `lan`: the server's own name on the home network. `atHome`: the server thinks this request came from home. */
  directPlayback?: { endpoints: { type: 'lan' | 'public'; url: string }[]; token: string; atHome?: boolean };
  /** Subtitles can be searched online (an administrator set up OpenSubtitles). */
  onlineSubtitles?: boolean;
  /** The quality chosen and what plays (an older server leaves it out). */
  quality?: QualityInfo;
}

export interface SearchResults {
  query: string;
  movies: MovieCard[];
  shows: ShowCard[];
  episodes: {
    id: number;
    showId: number;
    showTitle: string;
    seasonNumber: number;
    episodeNumber: number;
    title: string | null;
    stillPath: string | null;
    progress: Progress | null;
  }[];
}

// ---- admin

export interface ScanProgress {
  phase: 'discovering' | 'analyzing' | 'cleaning' | 'metadata' | 'done';
  processed: number;
  total: number;
  currentFile?: string | null;
}

export interface ScanState {
  status: 'scanning' | 'queued' | 'paused' | 'failed' | 'idle';
  running: { libraryId: number; progress: ScanProgress; startedAt: number } | null;
  queued: { libraryId: number; refreshMetadata: boolean; full: boolean }[];
  paused: { reason: 'manual' | 'low-disk'; since: number } | null;
  lastSuccess: { libraryId: number; at: number; durationMs: number | null } | null;
  lastFailure: { libraryId: number; at: number; message: string | null } | null;
  schedule: { intervalMinutes: number; nextAt: number | null; waitingForPlayback: boolean };
}

export type DiskLevel = 'ok' | 'low' | 'critical';

export interface DiskInfo {
  total: number;
  free: number;
  used: number;
  level: DiskLevel;
}

export interface ActiveStream {
  id: string;
  sessionId: number;
  userId: number;
  username: string;
  mediaFileId: number;
  movieId: number | null;
  episodeId: number | null;
  title: string;
  subtitle: string | null;
  mode: 'direct' | 'remux' | 'transcode';
  /** What the remux does with the audio, e.g. "AAC 5.1"; null = passed through. */
  audioConversion: string | null;
  container: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  showId: number | null;
  width: number | null;
  height: number | null;
  bitrate: number | null;
  device: string | null;
  startedAt: number;
  lastSeenAt: number;
  positionSec: number | null;
  durationSec: number | null;
  watchedSec: number;
}

/** One viewing in the activity log. */
export interface HistoryEntry {
  id: number;
  userId: number | null;
  username: string;
  kind: 'movie' | 'episode';
  movieId: number | null;
  episodeId: number | null;
  showId: number | null;
  title: string;
  subtitle: string | null;
  mode: 'direct' | 'remux' | 'transcode';
  audioConversion: string | null;
  container: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  bitrate: number | null;
  device: string | null;
  startedAt: number;
  endedAt: number | null;
  watchedSec: number;
  positionSec: number | null;
  durationSec: number | null;
}

export interface ActivityStats {
  days: number;
  from: number;
  totals: { plays: number; watchSec: number; movies: number; episodes: number; users: number };
  modes: { direct: { plays: number; watchSec: number }; remux: { plays: number; watchSec: number }; audioConverted: number };
  granularity: 'day' | 'week' | 'month';
  timeline: { period: string; watchSec: number; plays: number }[];
  topMovies: { id: number; title: string; subtitle: string | null; plays: number; watchSec: number }[];
  topShows: { id: number; title: string; plays: number; watchSec: number }[];
  topUsers: { userId: number | null; username: string; plays: number; watchSec: number }[];
  clients: { device: string; plays: number; watchSec: number }[];
}

export interface CacheInfo {
  bytes: number;
  files: number;
  unusedBytes: number;
  unusedFiles: number;
}

export interface StorageReport {
  disk: DiskInfo | null;
  velyx: { database: number; artwork: number; subtitles: number; fetchedSubtitles: number; avatars: number; backups: number; total: number };
  cache: { artwork: CacheInfo; subtitles: CacheInfo };
  thresholds: { lowBytes: number; criticalBytes: number };
  computedAt: number;
}

export interface Library {
  id: number;
  name: string;
  type: 'movies' | 'shows' | 'music';
  path: string;
  createdAt: number;
  lastScanAt: number | null;
  /** 'empty': the folder (or one below it) was empty while files were known; they were kept until the administrator confirms. */
  lastScanStatus: 'ok' | 'error' | 'running' | 'empty' | null;
  /** With 'empty': how many files were kept, and which folders were empty. */
  lastScanKept?: { files: number; folders: string[] } | null;
  lastScanMessage: string | null;
  itemCount: number;
  fileCount: number;
  available: boolean;
  scanning: ScanProgress | null;
  queued: boolean;
  /** Folder watching: new files are picked up automatically. */
  watching: boolean;
  watchError: string | null;
}

export interface AdminUser extends User {
  disabled: boolean;
  createdAt: number;
  lastLoginAt: number | null;
  /** Libraries this user may see; null = all libraries, including ones added later. */
  libraryIds: number[] | null;
  /** Sees Seerr (catalogue, search outside the library, requests); administrators always do. */
  seerrAccess: boolean;
  /** Requests per hour; null = the usual limit (20), 0 = no limit. */
  requestLimit?: number | null;
}

/** An invitation to use this server (Admin → Users). */
export interface Invite {
  id: string;
  label: string | null;
  /** null = every library. */
  libraryIds: number[] | null;
  url: string;
  createdAt: number;
  expiresAt: number;
  /** The Vidalune account that accepted it; their user is made when they first open the server. */
  acceptedBy: string | null;
}

export interface Dashboard {
  version: string;
  serverName: string;
  uptimeSec: number;
  node: string;
  platform: string;
  memory: { rss: number; systemTotal: number; systemFree: number };
  loadAverage: number[];
  cpus: number;
  ffprobe: string | null;
  activeStreams: number;
  cpu: { system: number | null; velyx: number | null };
  /** How busy this computer's own disks are (Linux; a NAS is not counted); null elsewhere or on an older server. */
  diskLoad?: { busy: number; readBytesPerSec: number; writeBytesPerSec: number } | null;
  streams: ActiveStream[];
  /** Where Vidalune keeps its own data. */
  disk: DiskInfo | null;
  /** Where the films and series are: one per disk, with the libraries on it. */
  mediaDisks: Array<DiskInfo & { libraries: { id: number; name: string }[] }>;
  backups: { latest: BackupFile | null; nextDue: number | null };
  probeQueue: { active: number; waiting: number };
  update: UpdateInfo & { checkedAt: number | null };
  tmdb: { configured: boolean; source: 'environment' | 'settings' | 'none'; via: 'own' | 'vidalune' | null };
  counts: { movies: number; shows: number; seasons: number; episodes: number; files: number; users: number; needsReview: number };
  storage: {
    mediaBytes: number;
    databaseBytes: number;
    cacheBytes: number;
    dataDisk: { total: number; free: number } | null;
    libraries: { id: number; name: string; path: string; disk: { total: number; free: number } | null }[];
  };
  lastScanAt: number | null;
  scan: ScanState;
  duplicates: { id: number; title: string; year: number | null; files: number }[];
}

export interface ServerSettings {
  serverName: string;
  serverUrl: string;
  tmdbStored?: boolean;
  tmdbLocalKey?: boolean;
  tvdb?: { mode: 'off' | 'own' | 'vidalune'; configured: boolean; available: boolean };
  tmdbLanguage: string;
  includeAdult: boolean;
  watchFolders: boolean;
  updateCheck: boolean;
  tmdb: { configured: boolean; source: 'environment' | 'settings' | 'none'; hint: string | null; via: 'own' | 'vidalune' | null; linked: boolean };
  version: string;
  mediaRoots: string[];
  /** Effective minutes between automatic scans (0 = off). */
  scanIntervalMinutes: number;
  /** settings = chosen here; environment = SCAN_INTERVAL_MINUTES. */
  scanIntervalSource: 'settings' | 'environment';
  /** SCAN_INTERVAL_MINUTES, used when no interval is chosen here. */
  scanIntervalDefault: number;
  scanOnStartup: boolean;
  deferScansWhilePlaying: boolean;
  segmentDetection: boolean;
  segmentVideo: boolean;
  /** Share found intros and credits with vidalune.com (on by default). */
  shareDetection: boolean;
  /** Shared detection with other Vidalune servers (through vidalune.com). */
  /** Extract embedded text subtitles ahead of time while the server is quiet. */
  subtitlePrefetch: boolean;
  subtitlePrefetchStatus: { enabled: boolean; pending: number; running: boolean; waitingFor: 'off' | 'playback' | 'scan' | 'window' | 'quiet' | 'other' | null };
  thumbnails: boolean;
  thumbnailsStatus: { enabled: boolean; pending: number; running: boolean; waitingFor: 'off' | 'playback' | 'scan' | 'window' | 'quiet' | 'other' | null };
  /** Maintenance window for background work, server time ("HH:MM"). */
  maintenanceStart: string;
  maintenanceEnd: string;
  /** Background work also outside the window once the server has been quiet for a while. */
  maintenanceOutside: boolean;
  /** How far ahead of the viewer the server converts before it rests (seconds of video). */
  aheadSeconds: number;
  /** "Automatic" quality away from home: the original, or at most this size. */
  remoteQuality: AppliedQuality;
  /** The server's clock now ("HH:MM") and its time zone, to check the window against. */
  serverTime: string;
  serverTimeZone: string;
}

export interface ReviewItem {
  id: number;
  type: 'movie' | 'show';
  title: string;
  parsedTitle: string;
  parsedYear: number | null;
  status: string;
  confidence: number | null;
  samplePath: string | null;
}

export interface MatchCandidate {
  id: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterPath: string | null;
  popularity: number;
  confidence: number;
}

export interface LogEntry {
  time: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  module: string;
  message: string;
  stack?: string;
}

/** The movie suggested on the card at the end of a movie (`/api/movies/:id/suggestion`). */
export interface MovieSuggestion {
  id: number;
  title: string;
  year: number | null;
  runtime: number | null;
  overview: string | null;
  backdropPath: string | null;
  posterPath: string | null;
  reason: 'collection' | 'similar';
}

/** `/api/admin/update`: a newer Vidalune and how this server was installed (administrators only). */
export interface UpdateInfo {
  current: string;
  install: 'docker' | 'deb' | 'windows' | 'other';
  latest: string | null;
  available: boolean;
  url: string | null;
}
