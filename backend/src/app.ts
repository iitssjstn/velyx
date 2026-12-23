import { SetupCode } from './services/setup-code.js';
import os from 'node:os';
import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fastifyCompress from '@fastify/compress';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import type { AppConfig } from './config.js';
import type { DB } from './db/client.js';
import { SESSION_COOKIE, SessionService, accountOf, resolveViewer, sessionCookieOptions, type SessionUser } from './auth/sessions.js';
import { SettingsService } from './services/settings.js';
import { tvdbSeries } from './services/tvdb.js';
import { TmdbClient, type FetchLike } from './services/tmdb.js';
import { PeopleLookup } from './services/people.js';
import { OpenSubtitlesClient } from './services/opensubtitles.js';
import { HlsSessions } from './playback/hls.js';
import { workerFingerprintRunner, workerSeasonRunner } from './services/segments/season-runner.js';
import { APP_VERSION } from './version.js';
import { ImageCache } from './services/images.js';
import { MetadataService } from './services/metadata.js';
import { FreshMetadata } from './services/fresh-metadata.js';
import { TrailerLookup } from './services/trailers.js';
import { LibraryScanner } from './services/scanner.js';
import { LidarrService } from './services/lidarr.js';
import { MusicBrainzService } from './services/musicbrainz.js';
import { MusicRequestDesk } from './services/music-requests.js';
import { ListenBrainzService } from './services/listenbrainz.js';
import { MusicDiscovery } from './services/music-discovery.js';
import { BazarrService, forgetSubtitleDelay, improvedSubtitle, subtitleIds } from './services/bazarr.js';
import { ScanManager } from './services/scan-manager.js';
import { LibraryWatcher } from './services/watcher.js';
import { createFfprobe, type Prober } from './services/probe.js';
import { limitProber, type LimitedProber } from './services/probe-queue.js';
import { HeavyWork } from './services/heavy-work.js';
import { EmbeddedSubtitleExtractor } from './services/subtitles.js';
import { SubtitlePrefetcher } from './services/subtitle-prefetch.js';
import { ThumbnailMaker, ThumbnailStore } from './services/thumbnails.js';
import { EpisodeStills } from './services/episode-stills.js';
import { inMaintenanceWindow } from './services/maintenance-window.js';
import { LibraryAccess } from './services/access.js';
import { AuditLog } from './services/audit.js';
import { BackupScheduler } from './services/backup-scheduler.js';
import { DiskMonitor, StorageService } from './services/storage.js';
import { StreamTracker } from './services/streams.js';
import { DetailAnalyzer } from './services/compatibility-report.js';
import { UpdateChecker } from './services/updates.js';
import { ffmpegAudioReader, SegmentDetector, type AudioReader } from './services/segments/detector.js';
import { SharedDetection } from './services/segments/shared.js';
import { ffmpegFrameReader, ffprobeChapterReader, type ChapterReader, type FrameReader } from './services/segments/readers.js';
import { PlaybackRegistry } from './playback/engine.js';
import { DirectPlayEngine } from './playback/direct-play.js';
import { RemuxEngine } from './playback/remux.js';
import { TranscodeEngine, TranscodingService, type EncoderSupport } from './playback/transcode.js';
import { createLogger } from './logger.js';
import { HttpError } from './http-error.js';
import { hasTranslation, requestLanguage, tr } from './i18n/index.js';
import { registerRoutes } from './routes/index.js';
import { NotificationService } from './services/notifications.js';
import { CleanupScheduler } from './services/cleanup-scheduler.js';
import { CloudService } from './services/cloud.js';
import { SeerrService } from './services/seerr.js';
import { DiscoverCatalog } from './services/discover-catalog.js';
import { ArrService } from './services/arr.js';
import { HistoryImport } from './services/history-import.js';
import { RequestDesk } from './services/requests.js';
import { UserNotices } from './services/user-notices.js';
import { OptimizationService } from './services/optimization.js';
import { isLoopback } from './services/relay-client.js';
import { libraries, musicTracks, onlineSubtitles as onlineSubtitleRows, subtitles as subtitleRows } from './db/schema.js';
import { castPath, verifyPlaybackJwt } from './services/cast.js';
import { MusicScanner, type LibraryAudioProber } from './services/music-scanner.js';
import { createAudioProbe } from './services/music-tags.js';

const log = createLogger('http');
const SLOW_REQUEST_MS = 2000;
/** Responses that last as long as a transfer or a job (streams, backups): never "slow". */
const LONG_RUNNING = /^\/api\/(media\/\d+\/(stream|remux)|admin\/backups(\/.*)?)$/;

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionToken: string | undefined;
    /** The device name of a Vidalune app session ("Pixel 8"); null for browsers. */
    appDevice: string | null;
    /** A Chromecast fetching with a cast token: the one file it may open. */
    castFile: number | null;
    /** A browser playing a music track from the direct address with a token: the one track it may open. */
    castTrack: number | null;
    /** The sign-in and start of the cast a cast token belongs to (renewals from the TV keep both). */
    castChain: { sid: string; root: number } | null;
  }
}

export interface AppContext {
  config: AppConfig;
  db: DB;
  settings: SettingsService;
  sessions: SessionService;
  /** First-run setup from outside the home network needs this code (in the log and the data folder). */
  setupCode: SetupCode;
  tmdb: TmdbClient;
  people: PeopleLookup;
  images: ImageCache;
  /** Pictures from the episode itself, for episodes TMDB has none of. */
  stills: EpisodeStills;
  metadata: MetadataService;
  /** Fresh metadata for a movie or show when its page is opened (at most once an hour). */
  freshMetadata: FreshMetadata;
  /** Trailers for detail pages, kept an hour. */
  trailers: TrailerLookup;
  scanner: LibraryScanner;
  scans: ScanManager;
  watcher: LibraryWatcher;
  playback: PlaybackRegistry;
  subtitleExtractor: EmbeddedSubtitleExtractor;
  /** Whole-file reads a viewer asked for: a few at once per viewer. */
  heavy: HeavyWork;
  subtitlePrefetch: SubtitlePrefetcher;
  /** Preview pictures for the seek bar, made ahead of time like the subtitles. */
  thumbnails: ThumbnailMaker;
  access: LibraryAccess;
  audit: AuditLog;
  backups: BackupScheduler;
  storage: StorageService;
  disk: DiskMonitor;
  streams: StreamTracker;
  analyzer: DetailAnalyzer;
  updates: UpdateChecker;
  /** FFprobe behind the shared concurrency limit. */
  probe: LimitedProber;
  /** Background intro and credits detection. */
  segments: SegmentDetector;
  /** Subtitle search and download (OpenSubtitles.com), when an API key is set. */
  openSubtitles: OpenSubtitlesClient;
  /** Messages for administrators (bell in the admin pages, optional Discord webhook). */
  notifications: NotificationService;
  /** Carries out own clean-up rules that plan deletions. */
  cleanupScheduler: CleanupScheduler;
  /** Link to a Vidalune account (opt-in). */
  cloud: CloudService;
  sharedDetection: SharedDetection;
  /** Requests through Seerr (optional). */
  seerr: SeerrService;
  /** Titles outside the library (rows, search, their pages): from TMDB, or from Seerr without it. */
  discover: DiscoverCatalog;
  /** Optional Sonarr and Radarr connections (admin actions only). */
  arr: ArrService;
  bazarr: BazarrService;
  /** Lidarr (optional): albums viewers ask for. */
  lidarr: LidarrService;
  musicRequests: MusicRequestDesk;
  /** MusicBrainz (optional, set up by the administrator): years, genres and covers of albums. */
  musicbrainz: MusicBrainzService;
  /** ListenBrainz (optional, set up by the administrator): similar artists for the radio and new music. */
  listenbrainz: ListenBrainzService;
  /** New music: similar artists suggested to administrators, or sent to Lidarr (a limit per week). */
  musicDiscovery: MusicDiscovery;
  /** The fetch the server uses for outside services (tests replace it). */
  fetchImpl?: FetchLike;
  /** Watch history from Plex or Jellyfin (Admin → Integrations). */
  historyImport: HistoryImport;
  requests: RequestDesk;
  notices: UserNotices;
  /** Serial queue for persistent playback-compatible media copies. */
  optimizations: OptimizationService;
  /** Converting video (opt-in) and the encoders this server has. */
  transcoding: TranscodingService;
  /** HLS pieces being made for players (the website). */
  hls: HlsSessions;
  startedAt: number;
}

/** More than 60 % of the processors in use (load average; always false where there is none). `ownLoad` is load we cause ourselves. */
export function machineBusy(ownLoad = 0): boolean {
  return Math.max(0, os.loadavg()[0] - ownLoad) / Math.max(1, os.cpus().length) > 0.6;
}

export interface BuildOptions {
  /** Whether the machine counts as busy (tests). */
  machineBusy?: () => boolean;
  /** Pause after each read while someone watches (tests: shorter). */
  segmentPaceMs?: number;
  prober?: Prober;
  /** Reads the tags of a music file (tests); FFprobe by default. */
  audioProber?: LibraryAudioProber;
  fetchImpl?: FetchLike;
  tmdbMinIntervalMs?: number;
  /** Quiet period before a folder change triggers a scan (default 30 s). */
  watchDebounceMs?: number;
  /** Pause between scanned files while someone is watching (default 250 ms). */
  scanYieldMs?: number;
  /** Audio source for intro/credits detection (tests pass synthetic audio). */
  audioReader?: AudioReader;
  /** Checks which video encoders work (tests pass a stand-in). */
  encoderDetector?: (ffmpegPath: string) => Promise<EncoderSupport>;
  /** Video frames and chapters for intro/credits detection; null turns the source off (tests). */
  frameReader?: FrameReader | null;
  chapterReader?: ChapterReader | null;
  /** How often waiting intro/credits detection looks again (default 30 s). */
  segmentRetryMs?: number;
  /** How often to ask Bazarr whether its queued job is done (default 3 s; tests: shorter). */
  bazarrPollMs?: number;
  /** Waits between two MusicBrainz requests (tests make it instant). */
  musicbrainzSleep?: (ms: number) => Promise<void>;
  /** Waits between two ListenBrainz requests (tests make it instant). */
  listenbrainzSleep?: (ms: number) => Promise<void>;
  /** The clock of the account service link (tests move it on). */
  cloudNow?: () => number;
  /** This machine's network cards and whether it runs in a Docker bridge network (tests set them). */
  cloudNetwork?: { interfaces: () => ReturnType<typeof import('node:os').networkInterfaces>; dockerBridge: () => boolean };
}

export function createContext(config: AppConfig, db: DB, opts: BuildOptions = {}): AppContext {
  const settings = new SettingsService(db, config);
  const notifications = new NotificationService(db, settings, opts.fetchImpl);
  const libraryName = (id: number) => db.select({ name: libraries.name }).from(libraries).where(eq(libraries.id, id)).get()?.name ?? `#${id}`;
  const sessions = new SessionService(db, config.sessionTtlDays);
  // Metadata through vidalune.com when there is no key here (the link is made below).
  const vidaluneTmdb = { tmdbAvailable: () => cloud.tmdbAvailable(), tmdb: (path: string, params: Record<string, string>) => cloud.tmdb(path, params) };
  const tmdb = new TmdbClient({
    getApiKey: () => settings.tmdbKey(),
    vidalune: vidaluneTmdb,
    getLanguage: () => settings.tmdbLanguage(),
    getIncludeAdult: () => settings.get().includeAdult,
    fetchImpl: opts.fetchImpl,
    minIntervalMs: opts.tmdbMinIntervalMs,
  });
  const images = new ImageCache(config.imageCacheDir, opts.fetchImpl);
  const metadata = new MetadataService(db, tmdb, images);
  const probe = limitProber(opts.prober ?? createFfprobe(config.ffprobePath), config.scanConcurrency);
  const scanner = new LibraryScanner(db, probe, metadata, config.scanConcurrency, undefined, new MusicScanner(db, opts.audioProber ?? createAudioProbe(config.ffprobePath)));
  const streams = new StreamTracker(db);
  // Set once the request desk exists (below): after a scan, what was asked for may be here now.
  let sweepRequests = () => {};
  const scans: ScanManager = new ScanManager(db, scanner, {
    playbackActive: () => streams.active().length > 0,
    deferWhilePlaying: () => settings.get().deferScansWhilePlaying,
    yieldMs: opts.scanYieldMs,
    // New episodes are analysed once scanning is done; own clean-up rules look at the new state.
    onIdle: () => {
      segments.enqueuePending();
      cleanupScheduler.run();
      subtitlePrefetch.poke();
      thumbnails.poke();
      void stills.prune().catch((err: unknown) => log.warn(`Could not clean up episode pictures: ${(err as Error).message}`));
      sweepRequests();
    },
    onScanDone: (libraryId, summary) => {
      if (summary.added > 0) notifications.notify('newMedia', { library: libraryName(libraryId), count: summary.added });
    },
    onScanFailed: (libraryId, message) => notifications.notify('scanFailed', { library: libraryName(libraryId), reason: message }),
  });
  const cloud = new CloudService({ baseUrl: config.cloudUrl, settings, version: APP_VERSION, fetchImpl: opts.fetchImpl, localPort: config.port, directTlsPort: config.directTlsPort, directPublicPort: () => settings.get().directPublicPort, now: opts.cloudNow, interfaces: opts.cloudNetwork?.interfaces, dockerBridge: opts.cloudNetwork?.dockerBridge });
  // Metadata through vidalune.com just became available (linked, or a key set there): what has none yet gets it.
  cloud.onTmdbAvailable = () => {
    if (settings.tmdbKey()) return;
    log.info('Metadata through vidalune.com available — fetching metadata for existing libraries');
    scans.enqueueAll(false);
  };
  const updates = new UpdateChecker(config.updateUrl, () => settings.get().updateCheck, opts.fetchImpl);
  cloud.onRelease = (release) => updates.learn(release);
  // Shared detection, for a server known to vidalune.com (linked or registered); never registers by itself.
  // Sending can be switched off; corrections and agreements are still received.
  const sharedDetection = new SharedDetection(db, cloud, () => settings.get().shareDetection);
  const segments: SegmentDetector = new SegmentDetector(db, opts.audioReader ?? ffmpegAudioReader(config.ffmpegPath), {
    enabled: () => settings.get().segmentDetection,
    // Watching does not stop detection: it goes slower, and waits only when the machine is busy.
    busy: () => (scans.active ? 'scan' : streams.active().length > 0 && (opts.machineBusy ?? machineBusy)() ? 'playback' : null),
    pace: () => (streams.active().length > 0 ? (opts.segmentPaceMs ?? 3000) : 0),
    video: () => settings.get().segmentVideo,
    retryMs: opts.segmentRetryMs,
    shared: sharedDetection,
    // Built server: a season is calculated in a thread of its own, so the server keeps answering.
    runSeason: workerSeasonRunner(new URL('./season-worker.js', import.meta.url)),
    fingerprint: workerFingerprintRunner(new URL('./season-worker.js', import.meta.url)),
  }, {
    frames: opts.frameReader === null ? undefined : (opts.frameReader ?? ffmpegFrameReader(config.ffmpegPath)),
    chapters: opts.chapterReader === null ? undefined : (opts.chapterReader ?? ffprobeChapterReader(config.ffprobePath)),
  });
  const watcher = new LibraryWatcher(db, scans, opts.watchDebounceMs);
  const playback = new PlaybackRegistry();
  playback.register(new DirectPlayEngine());
  const transcoding = new TranscodingService(config.ffmpegPath, () => settings.get().transcoding, opts.encoderDetector);
  const hls = new HlsSessions(config.ffmpegPath, config.ffprobePath, path.join(config.cacheDir, 'hls'), undefined, { aheadSeconds: () => settings.get().aheadSeconds });
  playback.register(new RemuxEngine(config.ffmpegPath, () => transcoding.current(), () => hls.convertingOther('')));
  // Last: only what neither plays as it is nor after repackaging is converted, when that is on.
  playback.register(new TranscodeEngine(() => transcoding.current()));
  const optimizations = new OptimizationService({ db, dataDir: config.dataDir, ffmpegPath: config.ffmpegPath, probe, transcoding, settings, busy: (ownLoad) => scans.active || (streams.active().length > 0 && (opts.machineBusy ? opts.machineBusy() : machineBusy(ownLoad))) });
  const subtitleExtractor = new EmbeddedSubtitleExtractor(config.ffmpegPath, config.subtitleCacheDir);
  // Subtitles and keyframes are prepared ahead of time: in the maintenance window, or once nobody has watched for a while.
  const subtitlePrefetch: SubtitlePrefetcher = new SubtitlePrefetcher(db, subtitleExtractor, {
    enabled: () => settings.get().subtitlePrefetch,
    busy: () => (scans.active ? 'scan' : streams.active().length > 0 ? 'playback' : null),
    inWindow: () => inMaintenanceWindow(new Date(), settings.get().maintenanceStart, settings.get().maintenanceEnd),
    outsideWindow: () => settings.get().maintenanceOutside,
    // Never at the same time as the preview pictures, so one file (or disk) is never read twice at once.
    otherWork: () => thumbnails.busy,
  }, hls);
  // Preview pictures for the seek bar: the same rules, and never while the subtitles are being read.
  const thumbnails: ThumbnailMaker = new ThumbnailMaker(db, new ThumbnailStore(config.ffmpegPath, path.join(config.dataDir, 'thumbnails')), {
    enabled: () => settings.get().thumbnails,
    busy: () => (scans.active ? 'scan' : streams.active().length > 0 ? 'playback' : null),
    otherWork: () => subtitlePrefetch.busy,
    inWindow: () => inMaintenanceWindow(new Date(), settings.get().maintenanceStart, settings.get().maintenanceEnd),
    outsideWindow: () => settings.get().maintenanceOutside,
  });
  const stills: EpisodeStills = new EpisodeStills(db, config.ffmpegPath, path.join(config.dataDir, 'cache', 'stills'), async () => (transcoding.support ?? (await transcoding.detect())).toneMap === true);
  const storage = new StorageService(db, config);
  // Critically low disk space pauses scans (which write artwork and rows); they resume on their own.
  const disk = new DiskMonitor(storage, (level, info) => {
    if (level === 'critical') scans.pause('low-disk');
    else scans.resume('low-disk');
    if (level !== 'ok') notifications.notify('storageLow', { disk: 'Vidalune data', free: `${(info.free / 1024 ** 3).toFixed(1)} GB` });
  });
  const backups = new BackupScheduler(
    db,
    config.backupDir,
    settings,
    () => (storage.dataDisk()?.level === 'critical' ? 'disk space is critically low' : null),
    (reason) => notifications.notify('backupFailed', { reason }),
  );
  const audit = new AuditLog(db);
  const cleanupScheduler: CleanupScheduler = new CleanupScheduler({
    db,
    settings,
    audit,
    notifications,
    playing: () => new Set(streams.active().map((s) => s.mediaFileId)),
    rescan: (libraryId) => scans.enqueue(libraryId),
  });
  // Subtitles come through vidalune.com. A key this server kept from before 0.18.1 is no longer used: forgotten.
  for (const k of ['openSubtitlesApiKey', 'openSubtitlesUsername', 'openSubtitlesPassword'] as const) if (settings.get()[k]) settings.delete(k);
  const openSubtitles = new OpenSubtitlesClient({ vidalune: cloud });
  const seerr = new SeerrService({ settings, fetchImpl: opts.fetchImpl });
  // Its own queue to TMDB: browsing the catalog does not wait behind a library scan.
  const discover = new DiscoverCatalog(
    new TmdbClient({ getApiKey: () => settings.tmdbKey(), vidalune: vidaluneTmdb, getLanguage: () => settings.tmdbLanguage(), fetchImpl: opts.fetchImpl, minIntervalMs: opts.tmdbMinIntervalMs }),
    seerr,
  );
  const arr = new ArrService({ settings, fetchImpl: opts.fetchImpl });
  const bazarr = new BazarrService({
    db,
    settings,
    arr,
    fetchImpl: opts.fetchImpl,
    pollMs: opts.bazarrPollMs,
    // Bazarr wrote next to the video: read its subtitles again. A synced subtitle matches the sound now,
    // so a correction viewers saved for it no longer applies.
    onDone: async (fileId, job) => {
      const before = subtitleIds(db, fileId);
      await scanner.refreshSubtitles(fileId);
      if (job.action === 'sync' && job.subtitle) forgetSubtitleDelay(db, fileId, job.subtitle);
      return improvedSubtitle(db, fileId, job, before);
    },
  });
  const lidarr = new LidarrService({ settings, fetchImpl: opts.fetchImpl });
  const musicRequests = new MusicRequestDesk({ db, lidarr });
  const musicbrainz = new MusicBrainzService({ db, settings, coverDir: path.join(config.dataDir, 'music-covers'), fetchImpl: opts.fetchImpl, sleep: opts.musicbrainzSleep });
  const listenbrainz = new ListenBrainzService({ db, settings, fetchImpl: opts.fetchImpl, sleep: opts.listenbrainzSleep });
  const musicDiscovery = new MusicDiscovery({ db, settings, listenbrainz, lidarr });
  const notices = new UserNotices(db);
  const requests = new RequestDesk(db, settings, arr, seerr, tmdb, notices, async (title, year) => {
    const s = settings.get();
    if (s.tvdbMode === 'own' && s.tvdbApiKey) return tvdbSeries({ apiKey: s.tvdbApiKey, pin: s.tvdbPin }, title, year, opts.fetchImpl);
    if (s.tvdbMode !== 'vidalune' || !cloud.linked() || !s.cloud?.tvdb) return null;
    const { id } = await cloud.tvdb(title, year);
    return id && Number.isSafeInteger(id) && id > 0 ? id : null;
  });
  sweepRequests = () => {
    void requests.sweep();
    // Music just scanned: requested albums may be here now, and new albums get their MusicBrainz details.
    void musicRequests.sweep().catch(() => {});
    void musicbrainz.run();
  };
  discover.states = requests;
  return { config, db, settings, sessions, setupCode: new SetupCode(config.dataDir), tmdb, people: new PeopleLookup(db, tmdb), images, stills, metadata, freshMetadata: new FreshMetadata(db, metadata), trailers: new TrailerLookup(tmdb, seerr), scanner, scans, watcher, playback, subtitleExtractor, heavy: new HeavyWork(), subtitlePrefetch, thumbnails, access: new LibraryAccess(db), audit, backups, storage, disk, streams, analyzer: new DetailAnalyzer(db, probe), updates, probe, segments, openSubtitles, notifications, cleanupScheduler, cloud, sharedDetection, seerr, discover, arr, bazarr, lidarr, musicRequests, musicbrainz, listenbrainz, musicDiscovery, fetchImpl: opts.fetchImpl, historyImport: new HistoryImport({ db, fetchImpl: opts.fetchImpl }), requests, notices, transcoding, optimizations, hls, startedAt: Date.now() };
}

export function requireUser(request: FastifyRequest, reply: FastifyReply, done: (err?: Error) => void): void {
  if (!request.user) {
    reply.code(401).send({ error: tr(requestLanguage(request), 'Sign in to continue.') });
    return;
  }
  done();
}

export function requireAdmin(request: FastifyRequest, reply: FastifyReply, done: (err?: Error) => void): void {
  if (!request.user) {
    reply.code(401).send({ error: tr(requestLanguage(request), 'Sign in to continue.') });
    return;
  }
  if (request.user.role !== 'admin') {
    reply.code(403).send({ error: tr(requestLanguage(request), 'Only administrators can do this.') });
    return;
  }
  done();
}

/**
 * Which proxies in front of Vidalune are believed about the visitor's address and HTTPS. A hop count
 * trusts exactly that many (e.g. 2 for Cloudflare + Nginx). Requests from this machine itself are
 * always believed: that is the Vidalune relay client, passing on who really asked.
 */
export function trustProxy(setting: AppConfig['trustProxy']): ((addr: string, hop: number) => boolean) | string[] {
  // A list of proxy addresses: Fastify's own "loopback" entry adds this machine.
  if (Array.isArray(setting)) return [...setting, 'loopback'];
  const configured = setting === true ? () => true : typeof setting === 'number' ? (_addr: string, hop: number) => hop < setting : () => false;
  return (addr, hop) => (hop === 0 && isLoopback(addr)) || configured(addr, hop);
}

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: trustProxy(ctx.config.trustProxy),
    bodyLimit: 4 * 1024 * 1024,
  });
  app.addHook('onClose', async () => {
    ctx.requests.stop();
    await ctx.optimizations.stop();
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        // The HLS player (hls.js) prepares video pieces in a worker it starts from a blob.
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        // Google's Cast SDK (casting to a Chromecast from Chrome), loaded only when a player opens.
        scriptSrc: ["'self'", 'https://www.gstatic.com'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        // Trailers: YouTube's player without cookies, only after the viewer presses "Trailer".
        frameSrc: ['https://www.youtube-nocookie.com'],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    hsts: false,
  });
  app.addHook('onSend', async (_request, reply, payload) => {
    const relay = ctx.cloud.status().relay;
    const directAccess = ctx.cloud.status().directAccess;
    const toOrigins = (candidates: Array<string | null | undefined>) => candidates.flatMap((candidate) => {
      if (!candidate) return [];
      try {
        const url = new URL(candidate);
        return url.protocol === 'http:' || url.protocol === 'https:' ? [url.origin] : [];
      } catch {
        return [];
      }
    });
    const relayOrigin = relay.enabled && relay.allowed && relay.url ? toOrigins([relay.url])[0] : null;
    const mediaOrigins = [...new Set(toOrigins([
      ctx.settings.serverUrl(),
      directAccess?.url,
      // At home: the server's own name on the home network (bare addresses cannot have a certificate).
      directAccess?.home?.url,
    ]).filter((origin) => origin !== relayOrigin))];
    const controlOrigins = [...new Set([...mediaOrigins, ...(relayOrigin ? [relayOrigin] : [])])];
    if (!controlOrigins.length && !mediaOrigins.length) return payload;
    const current = reply.getHeader('Content-Security-Policy');
    if (typeof current !== 'string') return payload;
    const directives = current.split(';').map((directive) => directive.trim());
    for (const [name, origins] of [['connect-src', controlOrigins], ['media-src', mediaOrigins]] as const) {
      for (const origin of origins) {
        const index = directives.findIndex((directive) => directive.startsWith(`${name} `));
        if (index < 0) directives.push(`${name} ${origin}`);
        else if (!directives[index]!.split(/\s+/).includes(origin)) directives[index] = `${directives[index]} ${origin}`;
      }
    }
    reply.header('Content-Security-Policy', directives.join('; '));
    return payload;
  });
  await app.register(cookie, { secret: ctx.config.sessionSecret });

  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', undefined);
  app.decorateRequest('appDevice', null);
  app.decorateRequest('castFile', null);
  app.decorateRequest('castTrack', null);
  app.decorateRequest('castChain', null);

  // Resolve the session for every API request.
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    // A Chromecast (it cannot sign in): a short-lived token that opens one file's stream,
    // subtitles and artwork, for the user who cast it — never anything else, never with a cookie.
    const castToken = (request.query as { cast?: unknown } | undefined)?.cast;
    if (castToken !== undefined) {
      const claims = typeof castToken === 'string' ? await verifyPlaybackJwt(ctx.config.sessionSecret, castToken) : null;
      const target = castPath(request.url.split('?')[0]);
      // What only Vidalune's cast player asks (POST: save progress, a new session; GET: what to show).
      const post = target === 'progress' || target === 'tv-session';
      const player = post || target === 'tv';
      if (!claims || !target || (post ? request.method !== 'POST' : request.method !== 'GET' && request.method !== 'HEAD')) return;
      const allowed =
        // Only a cast session's token (not a browser's direct-play one) may do what the cast player does.
        (player && claims.artwork === true) ||
        (typeof target === 'string' && target === 'image' && claims.artwork === true) ||
        (typeof target === 'object' && 'fileId' in target && claims.fileId > 0 && target.fileId === claims.fileId) ||
        (typeof target === 'object' && 'trackId' in target && claims.trackId !== undefined && target.trackId === claims.trackId) ||
        (typeof target === 'object' && 'albumId' in target && claims.trackId !== undefined && ctx.db.select({ album: musicTracks.albumId }).from(musicTracks).where(eq(musicTracks.id, claims.trackId)).get()?.album === target.albumId) ||
        (typeof target === 'object' && 'subtitleId' in target && target.table === 'subtitles' && ctx.db.select({ file: subtitleRows.mediaFileId }).from(subtitleRows).where(eq(subtitleRows.id, target.subtitleId)).get()?.file === claims.fileId) ||
        (typeof target === 'object' && 'subtitleId' in target && target.table === 'online' && ctx.db.select({ file: onlineSubtitleRows.mediaFileId }).from(onlineSubtitleRows).where(eq(onlineSubtitleRows.id, target.subtitleId)).get()?.file === claims.fileId);
      if (!allowed) return;
      // Who cast it: the profile watching (its progress), under its account (its libraries).
      const viewer = resolveViewer(ctx.db, claims.userId);
      if (!viewer) return;
      // Signed out (or signed out everywhere, a new password): the TV's token stops working too.
      if (!ctx.sessions.alive(accountOf(viewer), claims.sid)) return;
      request.castChain = { sid: claims.sid, root: claims.root };
      request.user = viewer;
      if (claims.trackId !== undefined) request.castTrack = claims.trackId;
      else request.castFile = claims.fileId;
      request.appDevice = claims.artwork === false ? null : 'Chromecast';
      return;
    }
    // The Vidalune app sends its token as "Authorization: Bearer …" instead of a cookie. Only tokens
    // handed out to the app are accepted this way, never a browser's session.
    const auth = request.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      const token = auth.slice(7).trim();
      const resolved = ctx.sessions.resolveSession(token, request.ip);
      if (resolved?.client === 'app') {
        request.sessionToken = token;
        request.user = resolved.user;
        request.appDevice = resolved.deviceName ?? 'Vidalune app';
      }
      return;
    }
    const raw = request.cookies[SESSION_COOKIE];
    if (!raw) return;
    const unsigned = request.unsignCookie(raw);
    if (!unsigned.valid || !unsigned.value) return;
    const resolved = ctx.sessions.resolveSession(unsigned.value, request.ip);
    if (resolved?.client === 'app') return;
    request.sessionToken = unsigned.value;
    request.user = resolved?.user ?? null;
    // The session was extended on the server: renew the cookie too, or the browser would still
    // drop it when the original sign-in expires, however often Vidalune is used.
    if (resolved?.extended) reply.setCookie(SESSION_COOKIE, unsigned.value, sessionCookieOptions(ctx.config.cookieSecure, request.protocol, ctx.sessions.ttlMs));
  });

  // Opened at home by its address ("192.168.1.10:8096"): that is the server's home address. Only learned
  // from someone signed in (not a cast token): any device on the network could otherwise point the home
  // name somewhere else and send home viewers the long way round.
  app.addHook('onRequest', async (request) => {
    if (!request.user || request.castFile !== null || request.castTrack !== null) return;
    ctx.cloud.noticeHost(request.headers.host, request.ip);
  });

  // A Chromecast loads the stream and subtitles from its own page (another origin): allowed for
  // requests opened by a cast token only.
  app.addHook('onSend', async (request, reply) => {
    if (request.castFile === null && request.castTrack === null) return;
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    reply.header('Access-Control-Allow-Origin', '*');
  });

  // CSRF defence: state-changing API calls must come from our own origin. Combined with SameSite=Lax
  // cookies and JSON-only bodies this blocks cross-site form posts.
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/') || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    // A cast token is not a cookie: a request it opened cannot be forged by another site.
    if (request.castFile !== null) return;
    const origin = request.headers.origin;
    if (origin) {
      let host: string;
      try {
        host = new URL(origin).host;
      } catch {
        return reply.code(403).send({ error: tr(requestLanguage(request), 'Invalid request origin.') });
      }
      const expected = request.headers['x-forwarded-host'] && ctx.config.trustProxy ? String(request.headers['x-forwarded-host']) : request.headers.host;
      if (host !== expected) return reply.code(403).send({ error: tr(requestLanguage(request), 'Cross-site requests are not allowed.') });
    }
    const ct = request.headers['content-type'];
    if (ct && !ct.startsWith('application/json')) return reply.code(415).send({ error: tr(requestLanguage(request), 'Requests must be JSON.') });
  });

  // Slow API calls are worth knowing about on old hardware. Streams and downloads last as long as
  // the transfer, so they are left out. At LOG_LEVEL=debug every API call is logged.
  app.addHook('onResponse', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    const ms = reply.elapsedTime;
    const path = request.url.split('?')[0];
    const line = `${request.method} ${path} ${reply.statusCode} ${ms.toFixed(0)}ms`;
    if (ms >= SLOW_REQUEST_MS && !LONG_RUNNING.test(path)) log.warn(`Slow request: ${line}`);
    else log.debug(line);
  });

  app.setErrorHandler((error, request, reply) => {
    const err = error as Error & { statusCode?: number; validation?: unknown };
    const lang = requestLanguage(request);
    if (err instanceof ZodError) {
      const first = err.issues[0];
      if (!first) return reply.code(400).send({ error: tr(lang, 'Invalid input.') });
      const field = first.path.join('.') || 'input';
      // Messages written for Vidalune are translated; library defaults are replaced by a plain one.
      const message = lang === 'en' || hasTranslation(first.message) ? tr(lang, first.message) : tr(lang, 'This value is not valid.');
      return reply.code(400).send({ error: `${field}: ${message}` });
    }
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: tr(lang, err.message, err.params) });
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status < 500) return reply.code(status).send({ error: err.message && lang === 'en' ? err.message : tr(lang, 'Invalid request.') });
    log.error(`${request.method} ${redactUrl(request.url)} failed`, err);
    const body: Record<string, unknown> = { error: tr(lang, 'Something went wrong.') };
    if (request.user?.role === 'admin') body.detail = { message: err.message, stack: err.stack };
    return reply.code(500).send(body);
  });

  // Text (JSON, subtitles, scripts) is sent compressed when the client accepts it. gzip only: cheap
  // enough for old hardware. Video, audio and images are already compressed and stay seekable.
  await app.register(fastifyCompress, { encodings: ['gzip'], threshold: 2048, customTypes: /^(?:application\/(?:json|javascript|manifest\+json)|text\/)/ });

  await registerRoutes(app, ctx);

  // ---- frontend (production build)
  const frontendDir = ctx.config.frontendDir;
  if (frontendDir && fs.existsSync(path.join(frontendDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: frontendDir,
      prefix: '/',
      wildcard: false,
      index: false,
      // The build writes .br and .gz next to scripts and styles: served as they are, no work per request.
      preCompressed: true,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    // index.html is tiny; reading it per request means a rebuilt frontend is picked up without a restart.
    const indexPath = path.join(frontendDir, 'index.html');
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.method !== 'GET') {
        return reply.code(404).send({ error: tr(requestLanguage(request), 'Not found.') });
      }
      let file: string;
      try {
        file = path.join(frontendDir, decodeURIComponent(request.url.split('?')[0]));
      } catch {
        file = '';
      }
      if (file.startsWith(frontendDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return reply.sendFile(path.relative(frontendDir, file));
      }
      // A script or style of another version (a tab from before an update) is missing, not a page.
      if (request.url.startsWith('/assets/')) return reply.code(404).send({ error: tr(requestLanguage(request), 'Not found.') });
      return reply.type('text/html').header('Cache-Control', 'no-cache').send(fs.readFileSync(indexPath, 'utf8'));
    });
  } else {
    app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: tr(requestLanguage(_request), 'Not found.') }));
  }

  return app;
}

/** A URL for the log, without the tokens that open media (cast links, tickets). */
export function redactUrl(url: string): string {
  return url.replace(/([?&](?:cast|ticket|token|access_token)=)[^&#]*/gi, '$1…');
}
