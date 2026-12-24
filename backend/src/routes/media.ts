import fs from 'node:fs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { accountOf, describeUserAgent, type SessionUser } from '../auth/sessions.js';
import { requireUser } from '../app.js';
import { libraries, mediaFiles, onlineSubtitles, subtitleDelays, subtitles, users, type AudioTrackInfo } from '../db/schema.js';
import { Catalog } from '../services/catalog.js';
import { localized } from '../services/localize.js';
import { moviePlaybackSegments, playbackSegments } from '../services/segments/store.js';
import { assertEpisode, assertMovie } from '../services/access.js';
import { delayBody, onlineSubtitleOption, vttQuery } from './online-subtitles.js';
import { resolveMediaPath } from '../services/paths.js';
import { readSubtitleAsVtt, shiftVtt } from '../services/subtitles.js';
import { DOLBY_AUDIO, parseRemuxQuery, remuxQueryKey, type RemuxEngine, type RemuxQuery, type VideoEncode } from '../playback/remux.js';
import { heightQuery, levelFor, levelOfProfile, profileFor, qualitySchema, resolveQuality, scaledEncode, type AppliedQuality, type QualityLevel } from '../playback/quality.js';
import { encodeFor } from '../playback/transcode.js';
import { thumbnailVersion } from '../services/thumbnails.js';
import { episodeStill, parseOwnStill } from '../services/episode-stills.js';
import { keyframesKey, playlist as hlsPlaylist, type HlsSource } from '../playback/hls.js';
import { HourlyQuota, IMAGE_DOWNLOADS_PER_HOUR, isValidImageRequest } from '../services/images.js';
import { NO_LANGUAGE, languageName } from '../services/parser.js';
import { HttpError, notFound, parseId } from '../http-error.js';
import { fileInfo } from './library.js';
import { canSeeFile } from '../services/access.js';
import { audioModeOptions, type PlaybackDecision } from '../playback/engine.js';
import { analyzePlayback } from '../playback/compatibility.js';
import { clientProfile, deviceSupport, effectiveCapabilities, profileName } from '../playback/client-profile.js';
import { requestLanguage } from '../i18n/index.js';
import { directEndpoints, isAccountControlUrl, makeRemoteGate } from '../services/direct-endpoints.js';
import { isHomeRequest, isSamePublicAddress } from '../services/remote-access.js';
import { CHROMECAST_CAPS, MAX_CAST_CHAIN_MS, playbackJwtExpiresAt, signPlaybackJwt } from '../services/cast.js';
import { createLogger } from '../logger.js';
import type { ReadyOptimization } from '../services/optimization.js';

const log = createLogger('playback');

export const capsBody = z
  .object({
    containers: z.array(z.string().max(20)).max(30).optional(),
    videoCodecs: z.array(z.string().max(20)).max(30).optional(),
    audioCodecs: z.array(z.string().max(20)).max(30).optional(),
    tenBitCodecs: z.array(z.string().max(20)).max(30).optional(),
    hdr: z.boolean().optional(),
    audioTrackSwitching: z.boolean().optional(),
    imageSubtitles: z.boolean().optional(),
    audioIndex: z.number().int().min(0).max(1000).optional(),
    audioChannels: z.enum(['stereo', 'surround']).optional(),
    boostVoices: z.boolean().optional(),
    levelVolume: z.boolean().optional(),
    optimizationId: z.number().int().positive().optional(),
    /** The viewer's quality choice; Automatic when left out. */
    quality: qualitySchema.optional(),
  })
  .default({});

/** ?offset= on subtitle URLs: seconds to subtract from every cue (for streams that start later). */
/** The correction a viewer saved for a subtitle that came with a file (`ext-<id>`, `emb-<index>`), or 0. */
function storedDelay(db: AppContext['db'], fileId: number, key: string): number {
  return db.select({ d: subtitleDelays.delaySec }).from(subtitleDelays).where(and(eq(subtitleDelays.mediaFileId, fileId), eq(subtitleDelays.subtitleKey, key))).get()?.d ?? 0;
}

/**
 * Where a subtitle file starts and how it is shifted: `offset=` for a stream that starts later, and the saved
 * correction unless the player asks `delay=` (the website and the app: 0, they shift it themselves). The TV
 * gets the saved correction applied; that one can change, so the file is not kept in the cache then.
 */
function subtitleShift(query: unknown, stored: number): { shift: number; cache: string } {
  const q = vttQuery.safeParse(query ?? {});
  if (!q.success) throw new HttpError(400, 'Invalid subtitle offset.');
  const delay = q.data.delay ?? stored;
  return { shift: (q.data.offset ?? 0) - delay, cache: q.data.delay === undefined ? 'private, no-cache' : 'private, max-age=3600' };
}

function needsCompatibilityCopy(decision: PlaybackDecision | null): boolean {
  return !decision || decision.engine === 'transcode' || decision.compatible === false || (decision.compatible === 'unknown' && decision.reasons.length > 0);
}

function withOptimization(decision: PlaybackDecision, optimization: ReadyOptimization): PlaybackDecision {
  const add = (url: string) => `${url}${url.includes('?') ? '&' : '?'}optimized=${optimization.id}`;
  return { ...decision, streamUrl: add(decision.streamUrl), ...(decision.hlsUrl ? { hlsUrl: add(decision.hlsUrl) } : {}), optimized: { id: optimization.id, profile: optimization.profile } };
}

/** A converted stream made smaller (`&h=720`). */
function atLevel(decision: PlaybackDecision, level: QualityLevel): PlaybackDecision {
  const add = (url: string) => `${url}${heightQuery(level)}`;
  return { ...decision, streamUrl: add(decision.streamUrl), ...(decision.hlsUrl ? { hlsUrl: add(decision.hlsUrl) } : {}) };
}

function variantAudioIndex(source: typeof mediaFiles.$inferSelect, variant: typeof mediaFiles.$inferSelect, sourceIndex: number): number | null {
  const position = (source.audioTracks ?? []).findIndex((track) => track.index === sourceIndex);
  return position < 0 ? null : (variant.audioTracks ?? [])[position]?.index ?? null;
}

/** How a viewer's device shows in the activity overview: "Vidalune app on Pixel 8" or "Chrome on Windows". */
function deviceLabel(request: FastifyRequest): string {
  return request.appDevice ? `Vidalune app on ${request.appDevice}` : describeUserAgent(request.headers['user-agent']);
}

export async function mediaRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const db = ctx.db;
  const imageDownloads = new HourlyQuota(IMAGE_DOWNLOADS_PER_HOUR);

  /** Looks up a media file and verifies it still lives inside its library folder. */
  function loadFile(idParam: string, user: SessionUser, optimizationId?: number, allowMissingSource = false) {
    const id = parseId(idParam);
    const row = db
      .select({ f: mediaFiles, root: libraries.path })
      .from(mediaFiles)
      .innerJoin(libraries, eq(libraries.id, mediaFiles.libraryId))
      .where(eq(mediaFiles.id, id))
      .get();
    // Files in libraries the user may not see answer exactly like missing ones.
    if (!row || !canSeeFile(db, ctx.access.scope(user), row.f.libraryId, row.f.id)) throw notFound('Media file');
    const sourcePath = resolveMediaPath(row.root, row.f.path);
    if (optimizationId !== undefined) {
      const optimization = ctx.optimizations.resolve(row.f.id, optimizationId, row.f.size, row.f.mtimeMs);
      const outputStat = fs.statSync(optimization.outputPath);
      const file = {
        ...row.f,
        size: outputStat.size,
        mtimeMs: Math.floor(outputStat.mtimeMs),
        container: optimization.probe.container ?? 'mp4',
        durationSec: optimization.probe.durationSec ?? row.f.durationSec,
        bitrate: optimization.probe.bitrate,
        videoCodec: optimization.probe.videoCodec,
        videoProfile: optimization.probe.videoProfile,
        videoBitDepth: optimization.probe.videoBitDepth,
        videoRange: optimization.probe.videoRange,
        width: optimization.probe.width,
        height: optimization.probe.height,
        fps: optimization.probe.fps,
        audioCodec: optimization.probe.audioCodec,
        audioChannels: optimization.probe.audioChannels,
        audioTracks: optimization.probe.audioTracks,
        subtitleTracks: row.f.subtitleTracks,
        probeError: null,
      };
      return { file, abs: optimization.outputPath, sourceFile: row.f, optimization };
    }
    if (!sourcePath && !allowMissingSource) throw new HttpError(404, 'Media file is no longer available. Try rescanning the library.');
    return { file: row.f, abs: sourcePath ?? '', sourceFile: row.f, optimization: null as ReadyOptimization | null };
  }

  function optimizationId(query: unknown): number | undefined {
    const value = (query as { optimized?: unknown } | undefined)?.optimized;
    if (value === undefined) return undefined;
    const result = z.coerce.number().int().positive().safeParse(value);
    if (!result.success) throw new HttpError(400, 'Invalid optimization id.');
    return result.data;
  }

  function subtitleList(file: typeof mediaFiles.$inferSelect, user: SessionUser) {
    const external = db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).all();
    const online = db.select().from(onlineSubtitles).where(eq(onlineSubtitles.mediaFileId, file.id)).all();
    // The corrections viewers saved, kept with the file; where a step is saved (delayUrl).
    const delays = new Map(db.select().from(subtitleDelays).where(eq(subtitleDelays.mediaFileId, file.id)).all().map((d) => [d.subtitleKey, d.delaySec]));
    const timing = (key: string) => ({ delay: delays.get(key) ?? 0, delayUrl: `/api/media/${file.id}/subtitles/${key}/delay` });
    return [
      ...external.map((s) => ({
        key: `ext-${s.id}`,
        kind: 'external' as const,
        label: s.label,
        language: s.language,
        languageName: s.language ? languageName(s.language) : null,
        // What sets this file apart from other subtitles in the same language.
        title: /\(SDH\)/i.test(s.label) ? 'SDH' : null,
        forced: s.forced,
        isDefault: false,
        url: `/api/subtitles/${s.id}.vtt`,
        ...timing(`ext-${s.id}`),
      })),
      ...(file.subtitleTracks ?? [])
        .filter((t) => t.textBased)
        .map((t) => ({
          key: `emb-${t.index}`,
          kind: 'embedded' as const,
          label: [t.title || languageName(t.language), t.isForced ? '(forced)' : ''].filter(Boolean).join(' '),
          language: t.language,
          languageName: t.language ? languageName(t.language) : null,
          title: t.title,
          forced: t.isForced,
          isDefault: t.isDefault,
          url: `/api/media/${file.id}/subtitles/${t.index}.vtt`,
          ...timing(`emb-${t.index}`),
        })),
      // Fetched from OpenSubtitles by someone before.
      ...online.map((row) => onlineSubtitleOption(row, user)),
    ];
  }

  /** On the server's home network (or on its own public address with the direct port open). */
  const atHome = (request: FastifyRequest) => {
    if (isHomeRequest(request, ctx.settings.get().homeNetworks)) return true;
    const direct = ctx.cloud.status().directAccess;
    return !!direct?.portOpen && isSamePublicAddress(request.ip, direct.publicIp);
  };

  /**
   * Playing at home is free; away from home it needs remote access on the Vidalune account that
   * owns this server (like the relay). Browsing the library works everywhere.
   */
  const remoteGate = makeRemoteGate(ctx);

  // GET and HEAD share one handler; an explicit HEAD route keeps our Content-Length intact
  // (Fastify's auto-generated HEAD route would reset it to 0).
  app.route<{ Params: { id: string } }>({
    method: ['GET', 'HEAD'],
    url: '/api/media/:id/stream',
    preHandler: [requireUser, remoteGate],
    handler: async (request, reply) => {
      const { file, abs } = loadFile(request.params.id, request.user!, optimizationId(request.query));
      if (request.method === 'GET') ctx.streams.touch(request.user!, file.id, 'direct', deviceLabel(request));
      const engine = ctx.playback.get('direct')!;
      return engine.serve(request, reply, file, abs);
    },
  });

  /**
   * Files scanned before 0.4.0 have no bit depth / HDR information. Look it up once, the first time
   * the file is played (one FFprobe run through the shared queue), so the decision can use it.
   * Detail pages ask for the same decision: a file that still gives no answer is not probed again.
   */
  const detailsTried = new Set<number>();
  async function ensureVideoDetails(file: typeof mediaFiles.$inferSelect, abs: string) {
    if (file.videoBitDepth !== null || file.probeError || !file.videoCodec || detailsTried.has(file.id)) return file;
    detailsTried.add(file.id);
    try {
      const info = await ctx.probe.urgent(abs);
      return db
        .update(mediaFiles)
        .set({ videoBitDepth: info.videoBitDepth, videoRange: info.videoRange })
        .where(eq(mediaFiles.id, file.id))
        .returning()
        .get();
    } catch (err) {
      log.warn(`Could not analyse ${abs}`, err);
      return file;
    }
  }


  // Playback analysis contains no media bytes. Keep it available through the account control tunnel;
  // the direct stream, remux, HLS segments and subtitle bodies enforce remote access themselves.
  app.post<{ Params: { id: string } }>('/api/media/:id/playback', { preHandler: requireUser }, async (request) => {
    const source = loadFile(request.params.id, request.user!, undefined, true);
    const { audioIndex, audioChannels, boostVoices, levelVolume, optimizationId: requestedOptimizationId, quality, ...reportedCaps } = capsBody.parse(request.body ?? {});
    // Someone plays this file: its seek-bar pictures are made first once the server is quiet.
    if (!ctx.thumbnails.store.ready(source.file.id, source.file)) ctx.thumbnails.prioritize(source.file.id);
    let loaded = requestedOptimizationId === undefined ? source : loadFile(request.params.id, request.user!, requestedOptimizationId);
    let file = loaded.abs ? await ensureVideoDetails(loaded.file, loaded.abs) : loaded.file;
    if (audioIndex !== undefined && !(file.audioTracks ?? []).some((t) => t.index === audioIndex)) throw new HttpError(400, 'Unknown audio track.');
    // Clients that do not report their formats are judged by what their kind of browser usually plays.
    const ua = request.headers['user-agent'];
    const { caps, confidence } = effectiveCapabilities(reportedCaps, clientProfile(ua));
    const lang = requestLanguage(request);
    // Without an explicit choice, the account's audio mode (voices boosted, night) counts, on every device.
    const account = accountAudio(request.user!.id);
    const options = { audioIndex, audioChannels, boostVoices: boostVoices ?? account.boostVoices, levelVolume: levelVolume ?? account.levelVolume, lang };
    let decision = ctx.playback.decide(file, caps, options);
    // A stored copy (the optimizer's) that plays on this device, with the same audio track.
    const tryCopy = (ready: ReadyOptimization) => {
      const candidate = loadFile(request.params.id, request.user!, ready.id);
      const candidateAudioIndex = audioIndex === undefined ? undefined : variantAudioIndex(source.sourceFile, candidate.file, audioIndex);
      if (audioIndex !== undefined && candidateAudioIndex === null) return null;
      const candidateOptions = { ...options, ...(typeof candidateAudioIndex === 'number' ? { audioIndex: candidateAudioIndex } : {}) };
      const candidateDecision = ctx.playback.decide(candidate.file, caps, candidateOptions);
      return candidateDecision && candidateDecision.compatible !== false ? { candidate, decision: candidateDecision } : null;
    };
    if (!loaded.optimization && needsCompatibilityCopy(decision)) {
      for (const ready of ctx.optimizations.findReadyVariants(file.id, file.size, file.mtimeMs)) {
        const found = tryCopy(ready);
        if (found) {
          loaded = found.candidate;
          file = found.candidate.file;
          decision = found.decision;
          break;
        }
      }
    }
    if (!loaded.optimization && !loaded.abs) throw new HttpError(404, 'Media file is no longer available. Try rescanning the library.');
    if (!decision) throw new HttpError(415, 'This file cannot be played.');
    // Quality: the original at home (Automatic), else the viewer's choice or the administrator's cap away
    // from home. Smaller than the source: the stored copy of that size, else converted live.
    const choice = quality ?? 'auto';
    const wanted = resolveQuality(choice, atHome(request), ctx.settings.get().remoteQuality);
    const level = levelFor(file, wanted);
    let limited = false;
    let applied: AppliedQuality = loaded.optimization ? levelOfProfile(loaded.optimization.profile) : 'original';
    if (level) {
      const profile = profileFor(level);
      const ready = profile && loaded.optimization?.profile !== profile ? ctx.optimizations.findReadyVariants(source.sourceFile.id, source.sourceFile.size, source.sourceFile.mtimeMs).find((r) => r.profile === profile) : undefined;
      const copy = ready ? tryCopy(ready) : null;
      // A stored copy plays already (this device needs it): its own number for the same audio track.
      // Someone who wants a smaller stream gets small audio too, not the original Dolby track.
      const copyAudio = loaded.optimization && audioIndex !== undefined ? variantAudioIndex(source.sourceFile, file, audioIndex) : undefined;
      const converted = copy ? null : ctx.playback.get('transcode')?.decide(file, caps, { ...options, ...(typeof copyAudio === 'number' ? { audioIndex: copyAudio } : {}), passDolby: false });
      if (copy) {
        loaded = copy.candidate;
        file = copy.candidate.file;
        decision = copy.decision;
        applied = level;
      } else if (converted && converted.compatible !== false) {
        decision = atLevel(converted, level);
        applied = level;
      } else limited = true;
    }
    if (loaded.optimization) decision = withOptimization(decision, loaded.optimization);
    const sourceFile = loaded.sourceFile;
    const external = db.select().from(subtitles).where(eq(subtitles.mediaFileId, sourceFile.id)).all();
    const analysis = analyzePlayback(file, caps, decision, ua, confidence, lang, request.appDevice, ctx.settings.get().transcoding.enabled);
    // Pieces (HLS): converted video is cut on a fixed grid. Copied video is cut at its keyframes, and
    // listing them reads the whole file (minutes on a NAS, starving the stream being watched): only
    // once they were found ahead of time (Admin → Maintenance, prepared in the maintenance window).
    // Until then copied video keeps the live stream.
    const hlsUrl = decision.hlsUrl && (decision.hlsUrl.includes('vt=1') || ctx.hls.ready(keyframesKey(file))) ? decision.hlsUrl : undefined;
    const { endpoints, atHome: home } = directEndpoints(ctx, request);
    const directPlayback = endpoints.length
      ? { endpoints, atHome: home, token: await signPlaybackJwt(ctx.config.sessionSecret, { userId: request.user!.id, fileId: file.id, expiresAt: playbackJwtExpiresAt(file.durationSec), artwork: false, ...castChainOf(request) }) }
      : undefined;
    // `applied`: what plays (the original, or the smaller size); `limited`: the wanted size could not be made here.
    const qualityView = { choice, applied, limited };
    return { decision: { ...decision, hlsUrl, mode: analysis.mode }, quality: qualityView, analysis, file: fileInfo(file, external, sourceFile), subtitles: subtitleList(sourceFile, request.user!), onlineSubtitles: ctx.openSubtitles.configured, ...(directPlayback ? { directPlayback } : {}) };
  });

  /**
   * Casting: what a Chromecast plays of this file (as it is, repackaged, or converted when the
   * administrator turned video conversion on), and a
   * short-lived token that lets the Chromecast fetch just this file's stream, subtitles and artwork.
   * The sender (the app or the browser) builds the addresses with the token and its own server
   * address; the Chromecast itself is checked like any viewer (home network or remote access).
   */
  app.post('/api/cast/session', { preHandler: requireUser }, async (request) => {
    const body = z.object({ fileId: z.number().int().positive(), audioIndex: z.number().int().min(0).max(1000).optional(), optimizationId: z.number().int().positive().optional() }).parse(request.body);
    const session = await castSession(request, body);
    warmNextEpisode(request, body.fileId);
    return session;
  });

  /** Whether a file is ready to be cast (see `preparing` above): its keyframes are known, still read, or unreadable. */
  app.get('/api/cast/ready', { preHandler: requireUser }, async (request) => {
    const q = z.object({ fileId: z.coerce.number().int().positive(), optimizationId: z.coerce.number().int().positive().optional() }).strict().parse(request.query);
    const { file, abs } = q.optimizationId === undefined ? loadFile(String(q.fileId), request.user!) : loadFile(String(q.fileId), request.user!, q.optimizationId);
    const key = keyframesKey(file);
    let state = ctx.hls.preparing(key);
    // Not being read (the server restarted since the cast began): read now.
    if (state === null) {
      void ctx.heavy.track(accountOf(request.user!), `keyframes:${key}`, () => ctx.hls.prepare(key, abs)).catch(() => undefined);
      state = ctx.hls.preparing(key) ?? 'reading';
    }
    return { state };
  });

  const catalog = new Catalog(db);
  const code = (season: number, episode: number) => `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;

  /** The title a cast token opens (a movie or an episode), checked against what the user may see. */
  function castTitle(request: FastifyRequest) {
    const file = db.select({ movieId: mediaFiles.movieId, episodeId: mediaFiles.episodeId }).from(mediaFiles).where(eq(mediaFiles.id, request.castFile!)).get();
    const scope = ctx.access.scope(request.user!);
    if (file?.episodeId) return { kind: 'episode' as const, episode: assertEpisode(db, scope, file.episodeId) };
    if (file?.movieId) return { kind: 'movie' as const, movie: assertMovie(db, scope, file.movieId) };
    throw notFound('File');
  }

  /** The episode after this one, when it is on the server and the user may see it. */
  function nextEpisode(request: FastifyRequest, episodeId: number) {
    const next = catalog.nextEpisode(episodeId);
    const file = next ? catalog.primaryFile({ episodeId: next.id }) : null;
    if (!next || !file) return null;
    try {
      return { row: assertEpisode(db, ctx.access.scope(request.user!), next.id), file };
    } catch {
      return null;
    }
  }

  /** How the TV names an episode: the show above, "S01E07 — Title" below (like the website). */
  const episodeItem = (request: FastifyRequest, row: ReturnType<typeof assertEpisode>, fileId: number) => {
    const lang = request.user!.language;
    const title = localized(row.e, lang).title;
    const progress = catalog.episodeProgress(request.user!.id, [row.e.id]).get(row.e.id);
    return {
      kind: 'episode' as const,
      id: row.e.id,
      fileId,
      title: localized(row.s, lang).title ?? row.s.title,
      subtitle: `${code(row.e.seasonNumber, row.e.episodeNumber)}${title ? ` — ${title}` : ''}`,
      posterPath: row.s.posterPath,
      stillPath: row.e.stillPath ?? episodeStill(db, row.e.id),
      resumeAt: progress && !progress.completed ? progress.positionSec : 0,
    };
  };

  /** "Tamil 5.1", with the title the file gives the track (often the name of the release) apart from it. */
  const audioLine = (track: AudioTrackInfo) => {
    const title = track.title?.trim() || null;
    const language = track.language && !NO_LANGUAGE.has(track.language.toLowerCase()) ? languageName(track.language) : null;
    const channels = track.channels === 6 ? '5.1' : track.channels === 8 ? '7.1' : track.channels === 2 ? 'stereo' : track.channels === 1 ? 'mono' : null;
    return {
      label: [language ?? title ?? `#${track.index}`, channels].filter(Boolean).join(' '),
      note: language && title && title.toLowerCase() !== language.toLowerCase() ? title : null,
    };
  };

  /**
   * Vidalune's cast player asking, with its cast token, what it needs to be operated with a remote: the
   * intro, recap and credits to skip, the audio tracks to choose from, and the episode that follows.
   */
  app.get('/api/cast/tv', { preHandler: requireUser }, async (request) => {
    if (request.castFile === null) throw new HttpError(403, 'Only a Chromecast can ask this.');
    const title = castTitle(request);
    const file = db.select({ audioTracks: mediaFiles.audioTracks }).from(mediaFiles).where(eq(mediaFiles.id, request.castFile)).get();
    const audio = (file?.audioTracks ?? []).map((track) => ({ index: track.index, ...audioLine(track), language: track.language }));
    if (title.kind === 'movie') {
      // A movie's credits (skip them, the end of the film): detected for this file only.
      const credits = moviePlaybackSegments(db, title.movie.id);
      return { item: { kind: 'movie', id: title.movie.id }, audio, segments: credits && (credits.fileId === null || credits.fileId === request.castFile) ? credits : null, next: null };
    }
    const segments = playbackSegments(db, title.episode.e.id);
    const next = nextEpisode(request, title.episode.e.id);
    // The TV asks this for every title it starts: the episode after it gets ready meanwhile.
    warmNextEpisode(request, request.castFile);
    return {
      item: { kind: 'episode', id: title.episode.e.id },
      audio,
      // Detected for this file (another file of the episode has its own times).
      segments: segments && (segments.fileId === null || segments.fileId === request.castFile) ? segments : null,
      next: next ? { ...episodeItem(request, next.row, next.file.id), durationSec: next.file.durationSec } : null,
    };
  });

  /**
   * A new cast session from the TV itself, with its cast token: the same file with another audio track,
   * or the next episode. The TV loads it, so whoever cast it sees the TV continue on their phone too.
   */
  app.post('/api/cast/tv/session', { preHandler: requireUser }, async (request) => {
    if (request.castFile === null) throw new HttpError(403, 'Only a Chromecast can ask this.');
    // `audioLanguage`: the language the TV plays now, so the next episode starts in it too (when it has it).
    const body = z.object({ next: z.boolean().optional(), audioIndex: z.number().int().min(0).max(1000).optional(), audioLanguage: z.string().trim().min(1).max(16).optional() }).strict().parse(request.body ?? {});
    const title = castTitle(request);
    if (body.next) {
      if (title.kind !== 'episode') throw notFound('Next episode');
      const next = nextEpisode(request, title.episode.e.id);
      if (!next) throw notFound('Next episode');
      const want = body.audioLanguage?.toLowerCase();
      const same = want ? (next.file.audioTracks ?? []).find((t) => t.language?.toLowerCase() === want) : undefined;
      return { ...(await castSession(request, { fileId: next.file.id, ...(same && !same.isDefault ? { audioIndex: same.index } : {}) }, true)), item: episodeItem(request, next.row, next.file.id) };
    }
    const session = await castSession(request, { fileId: request.castFile, ...(body.audioIndex !== undefined ? { audioIndex: body.audioIndex } : {}) }, true);
    if (title.kind === 'episode') return { ...session, item: episodeItem(request, title.episode, request.castFile) };
    const progress = catalog.movieProgress(request.user!.id, [title.movie.id]).get(title.movie.id);
    return { ...session, item: { kind: 'movie', id: title.movie.id, fileId: request.castFile, title: localized(title.movie, request.user!.language).title ?? title.movie.title, subtitle: title.movie.year ? String(title.movie.year) : null, posterPath: title.movie.posterPath, stillPath: null, resumeAt: progress && !progress.completed ? progress.positionSec : 0 } };
  });
  // The cast player's page (cast.vidalune.com) asks first: it is another origin.
  for (const url of ['/api/cast/tv', '/api/cast/tv/session'])
    app.options(url, async (_request, reply) =>
      reply.code(204).header('Access-Control-Allow-Origin', '*').header('Access-Control-Allow-Methods', 'GET, POST').header('Access-Control-Allow-Headers', 'Content-Type').header('Access-Control-Max-Age', '600').send(),
    );

  /** What a Chromecast is given for one file: its stream (as it is, repackaged or converted), a token for it, its subtitles. */
  /** A cast that plays copied video in pieces: its list of pieces is made from the file's keyframes. */
  const castNeedsKeyframes = (decision: { engine: string; streamUrl: string }) => decision.engine !== 'direct' && !decision.streamUrl.includes('vt=1');

  /**
   * Starts reading the keyframes of the episode after this file's, in the background, so the TV can go
   * on to it (or the viewer switch to it) without waiting.
   */
  function warmNextEpisode(request: FastifyRequest, fileId: number): void {
    const episodeId = db.select({ episodeId: mediaFiles.episodeId }).from(mediaFiles).where(eq(mediaFiles.id, fileId)).get()?.episodeId;
    const next = episodeId ? nextEpisode(request, episodeId) : null;
    if (!next) return;
    try {
      const { file, abs } = loadFile(String(next.file.id), request.user!);
      const decision = ctx.playback.decide(file, CHROMECAST_CAPS, { audioChannels: 'stereo', lang: requestLanguage(request) });
      if (decision && castNeedsKeyframes({ engine: decision.engine, streamUrl: decision.streamUrl })) void ctx.hls.learn(keyframesKey(file), abs).catch(() => undefined);
    } catch {
      // Not playable or gone: nothing to get ready.
    }
  }

  /** The processing the account's audio mode asks for. */
  function accountAudio(userId: number) {
    const mode = db.select({ mode: users.prefAudioMode }).from(users).where(eq(users.id, userId)).get()?.mode ?? 'normal';
    return audioModeOptions(mode);
  }

  /** The sign-in a playback token belongs to and when its cast began: carried on by the TV, else this request's. */
  function castChainOf(request: FastifyRequest): { sid: string; root: number } {
    if (request.castChain) return request.castChain;
    if (!request.sessionToken) throw new HttpError(401, 'Sign in first.');
    return { sid: ctx.sessions.publicIdOf(request.sessionToken), root: Date.now() };
  }

  async function castSession(request: FastifyRequest, body: { fileId: number; audioIndex?: number; optimizationId?: number }, wait = false) {
    // A new token from the TV itself carries on the cast it belongs to, for so long; then cast again.
    const chain = castChainOf(request);
    if (Date.now() - chain.root > MAX_CAST_CHAIN_MS) throw new HttpError(403, 'Cast again from your phone or browser.');
    const source = loadFile(String(body.fileId), request.user!);
    let loaded = body.optimizationId === undefined ? source : loadFile(String(body.fileId), request.user!, body.optimizationId);
    let file = await ensureVideoDetails(loaded.file, loaded.abs);
    if (body.audioIndex !== undefined && !(file.audioTracks ?? []).some((t) => t.index === body.audioIndex)) throw new HttpError(400, 'Unknown audio track.');
    const lang = requestLanguage(request);
    const options = { audioIndex: body.audioIndex, audioChannels: 'stereo' as const, ...accountAudio(request.user!.id), passDolby: false, lang };
    let decision = ctx.playback.decide(file, CHROMECAST_CAPS, options);
    if (!loaded.optimization && needsCompatibilityCopy(decision)) {
      for (const ready of ctx.optimizations.findReadyVariants(file.id, file.size, file.mtimeMs)) {
        const candidate = loadFile(String(body.fileId), request.user!, ready.id);
        const candidateAudioIndex = body.audioIndex === undefined ? undefined : variantAudioIndex(source.sourceFile, candidate.file, body.audioIndex);
        if (body.audioIndex !== undefined && candidateAudioIndex === null) continue;
        const candidateOptions = { ...options, ...(typeof candidateAudioIndex === 'number' ? { audioIndex: candidateAudioIndex } : {}) };
        const candidateDecision = ctx.playback.decide(candidate.file, CHROMECAST_CAPS, candidateOptions);
        if (candidateDecision && candidateDecision.compatible !== false) {
          loaded = candidate;
          file = candidate.file;
          decision = candidateDecision;
          break;
        }
      }
    }
    if (!decision || decision.compatible === false) throw new HttpError(415, 'This file cannot be played on a Chromecast without converting the video. An administrator can turn on video conversion (Admin → Playback).');
    if (loaded.optimization) decision = withOptimization(decision, loaded.optimization);
    const inPieces = <D extends { streamUrl: string }>(d: D) => ({ ...d, streamUrl: d.streamUrl.replace(/\/remux(?=\?)/, '/hls/index.m3u8'), seek: 'range' as const });
    const castDecision = decision.engine === 'direct' ? decision : inPieces(decision);
    // The same stream with the Dolby track untouched. A Chromecast only plays that when the TV or
    // receiver behind it does, which only the TV can tell: it picks this one itself (cast/dolby.js),
    // everyone else keeps the converted audio.
    const dolbyCodec = decision.engine === 'direct' ? null : ((file.audioTracks ?? []).find((t) => t.index === decision!.audioIndex)?.codec ?? null);
    const withDolby = dolbyCodec && DOLBY_AUDIO.has(dolbyCodec) ? ctx.playback.get(decision.engine)?.decide(file, CHROMECAST_CAPS, { ...options, audioIndex: decision.audioIndex ?? undefined, passDolby: true }) : null;
    const dolby = withDolby?.streamUrl.includes('copy=1') ? { streamUrl: inPieces(loaded.optimization ? withOptimization(withDolby, loaded.optimization) : withDolby).streamUrl, codec: dolbyCodec as 'ac3' | 'eac3' } : null;
    // Copied video in pieces needs the file's keyframes for its list of pieces, read from the whole
    // file (minutes on a NAS). A TV gives up long before that: the read starts now, the sender waits.
    let preparing = castNeedsKeyframes(castDecision) && !ctx.hls.ready(keyframesKey(file));
    if (preparing && wait) {
      // The TV itself asks (the next episode, another audio track): it waits for the answer.
      await ctx.heavy.track(accountOf(request.user!), `keyframes:${keyframesKey(file)}`, () => ctx.hls.prepare(keyframesKey(file), loaded.abs)).catch((err) => {
        if (err instanceof HttpError && err.statusCode === 429) throw err;
        throw new HttpError(409, 'This file could not be read. Scan the library again, or replace the file.');
      });
      preparing = false;
    } else if (preparing) void ctx.heavy.track(accountOf(request.user!), `keyframes:${keyframesKey(file)}`, () => ctx.hls.prepare(keyframesKey(file), loaded.abs)).catch(() => undefined);
    const expiresAt = playbackJwtExpiresAt(file.durationSec);
    const token = await signPlaybackJwt(ctx.config.sessionSecret, { userId: request.user!.id, fileId: file.id, expiresAt, artwork: true, ...chain });
    const directAccess = ctx.cloud.status().directAccess;
    const directUrl = directAccess?.url ?? null;
    const publicDirectUrl = directUrl && !isAccountControlUrl(directUrl, ctx.config.cloudUrl) ? directUrl : null;
    // Cast from home: the TV is at home too, so it may play over the server's own name on the home
    // network (it checks first that the name answers, and else keeps the public address).
    const atHomeNow = isHomeRequest(request, ctx.settings.get().homeNetworks) || isSamePublicAddress(request.ip, directAccess?.publicIp);
    const homeUrl = atHomeNow && publicDirectUrl && directAccess?.home?.url ? directAccess.home.url : null;
    const configuredServerUrl = ctx.settings.serverUrl();
    const publicServerUrl = configuredServerUrl && !isAccountControlUrl(configuredServerUrl, ctx.config.cloudUrl) ? configuredServerUrl : null;
    return {
      token,
      expiresAt,
      // Which server this is: a TV with the Vidalune app (Cast Connect) plays the title itself when it
      // is signed in to this server.
      serverId: ctx.settings.get().cloud?.serverId ?? null,
      directUrl: publicDirectUrl,
      homeUrl,
      serverUrl: publicDirectUrl || publicServerUrl,
      decision: castDecision,
      dolby,
      // Load it on the TV once GET /api/cast/ready says so.
      preparing,
      contentType: decision.engine === 'direct' ? (file.container === 'webm' ? 'video/webm' : 'video/mp4') : 'application/vnd.apple.mpegurl',
      // Text subtitles only (a Chromecast shows WebVTT), from this file.
      subtitles: subtitleList(loaded.sourceFile, request.user!).filter((s) => s.kind === 'external' || s.kind === 'embedded'),
    };
  }

  /** The current device: its name and what it plays, from the formats the browser reports. */
  app.post('/api/playback/device', { preHandler: requireUser }, async (request) => {
    const { audioIndex: _a, audioChannels: _c, boostVoices: _b, levelVolume: _l, ...reportedCaps } = capsBody.parse(request.body ?? {});
    const profile = clientProfile(request.headers['user-agent']);
    const { confidence } = effectiveCapabilities(reportedCaps, profile);
    const lang = requestLanguage(request);
    return { device: profileName(profile, lang), family: profile.family, confidence, formats: deviceSupport(reportedCaps, profile, lang) };
  });

  /** What a remux request does with the audio, for the activity log (null = passed through). */
  function remuxAudioLabel(q: Record<string, string | undefined>): string | null {
    if (q.audio === 'none' || q.copy === '1') return null;
    return `AAC ${q.ch === '6' ? '5.1' : 'stereo'}${q.voice === '1' ? ' · voices boosted' : ''}${q.level === '1' ? ' · volume levelled' : ''}`;
  }

  // Live remux: video copied, audio converted when needed. Seeking = request again with ?start=.
  app.get<{ Params: { id: string } }>('/api/media/:id/remux', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { file, abs } = loadFile(request.params.id, request.user!, optimizationId(request.query));
    // A HEAD request only asks whether the stream exists: never start FFmpeg for it.
    if (request.method === 'HEAD') return reply.code(200).header('Content-Type', 'video/mp4').header('Accept-Ranges', 'none').send();
    const q = request.query as Record<string, string | undefined>;
    ctx.streams.touch(request.user!, file.id, q.vt === '1' ? 'transcode' : 'remux', deviceLabel(request), remuxAudioLabel(q));
    return ctx.playback.get('remux')!.serve(request, reply, file, abs);
  });

  // HLS: the same stream in short pieces (the website's player). The list is made from the file's
  // keyframes (or a 4-second grid when the video is converted); pieces are made as they are asked for.
  async function hlsSource(request: FastifyRequest, file: typeof mediaFiles.$inferSelect, abs: string): Promise<HlsSource> {
    const q = request.query as RemuxQuery;
    const parsed = parseRemuxQuery(file, q);
    if ('error' in parsed) throw new HttpError(400, parsed.error);
    let encode: VideoEncode | null = null;
    const vt = q.vt === '1';
    const key = `${request.user!.id}:${file.id}:${file.size}:${file.mtimeMs}:${remuxQueryKey(parsed.plan, vt, parsed.level)}`;
    if (vt) {
      const t = ctx.transcoding.current();
      if (!t) throw new HttpError(403, 'Video conversion is turned off on this server.');
      const remux = ctx.playback.get('remux') as RemuxEngine;
      // The viewer's own earlier title they moved on from does not count (switching while casting).
      if (!ctx.hls.convertingFor(key)) ctx.hls.releaseMovedOn(key);
      // Checked when a viewer starts, not on each piece: one who was let in is never cut off mid-film.
      if (t.maxStreams !== null && !ctx.hls.convertingFor(key) && ctx.hls.convertingOther(key) + remux.activeTranscodes >= t.maxStreams) {
        throw new HttpError(503, 'The server is already converting {n} videos, its limit. Try again in a moment.', { n: t.maxStreams });
      }
      const base = encodeFor(t.encode, file, t.toneMap);
      encode = parsed.level ? scaledEncode(base, parsed.level) : base;
    }
    const layout = await ctx.hls.layout(keyframesKey(file), abs, file.durationSec ?? 0, vt);
    return { key, input: abs, videoCodec: file.videoCodec, plan: parsed.plan, level: parsed.level, layout, encode };
  }
  const hlsLoad = (request: FastifyRequest<{ Params: { id: string } }>) => {
    const { file, abs } = loadFile(request.params.id, request.user!, optimizationId(request.query));
    if (!file.durationSec) throw new HttpError(409, 'The length of this file is not known yet. Try again after the next scan.');
    return { file, abs };
  };

  app.get<{ Params: { id: string } }>('/api/media/:id/hls/index.m3u8', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { file, abs } = hlsLoad(request);
    const src = await hlsSource(request, file, abs);
    const q = request.query as RemuxQuery;
    ctx.streams.touch(request.user!, file.id, q.vt === '1' ? 'transcode' : 'remux', deviceLabel(request), remuxAudioLabel(q as Record<string, string | undefined>));
    const castToken = (request.query as RemuxQuery & { cast?: unknown }).cast;
    const optimized = optimizationId(request.query);
    const query = `${remuxQueryKey(src.plan, q.vt === '1', src.level)}${optimized ? `&optimized=${optimized}` : ''}${typeof castToken === 'string' ? `&cast=${encodeURIComponent(castToken)}` : ''}`;
    return reply.type('application/vnd.apple.mpegurl').header('Cache-Control', 'no-store').send(hlsPlaylist(src.layout, query));
  });

  app.get<{ Params: { id: string } }>('/api/media/:id/hls/init.mp4', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { file, abs } = hlsLoad(request);
    const src = await hlsSource(request, file, abs);
    const path_ = await ctx.hls.init(src).catch((err: Error) => {
      throw new HttpError(500, 'The stream could not be started ({reason}).', { reason: err.message.slice(0, 200) });
    });
    return reply.type('video/mp4').header('Cache-Control', 'no-store').send(fs.createReadStream(path_));
  });

  app.get<{ Params: { id: string; n: string } }>('/api/media/:id/hls/seg/:n.m4s', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { file, abs } = hlsLoad(request);
    const n = Number(request.params.n);
    const src = await hlsSource(request, file, abs);
    if (!Number.isInteger(n) || n < 0 || n >= src.layout.starts.length) throw new HttpError(404, 'Not found.');
    const q = request.query as RemuxQuery;
    ctx.streams.touch(request.user!, file.id, q.vt === '1' ? 'transcode' : 'remux', deviceLabel(request), remuxAudioLabel(q as Record<string, string | undefined>));
    const path_ = await ctx.hls.segment(src, n).catch((err: Error) => {
      throw new HttpError(500, 'The stream could not be started ({reason}).', { reason: err.message.slice(0, 200) });
    });
    return reply.type('video/iso.segment').header('Cache-Control', 'no-store').send(fs.createReadStream(path_));
  });

  /**
   * Where a remux stream for ?t= will really start. The player requests the stream with ?start=`seek`
   * and treats `start` as stream time 0, so the clock and subtitles line up with the picture.
   */
  app.get<{ Params: { id: string }; Querystring: { t?: string } }>('/api/media/:id/keyframe', { preHandler: requireUser }, async (request) => {
    const { file, abs } = loadFile(request.params.id, request.user!, optimizationId(request.query));
    const t = Number(request.query.t ?? 0);
    if (!Number.isFinite(t) || t < 0) throw new HttpError(400, 'Invalid time.');
    const target = file.durationSec ? Math.min(t, Math.max(0, file.durationSec - 1)) : t;
    const engine = ctx.playback.get('remux') as RemuxEngine;
    // Keyframes read ahead of time belong to the original file, not to a compatible copy.
    const keyframes = optimizationId(request.query) ? null : ctx.hls.storedKeyframes(keyframesKey(file));
    const landing = await ctx.heavy.track(accountOf(request.user!), `seek:${file.id}:${target}`, () => engine.findLanding(abs, target, keyframes));
    return { start: landing.start, exact: landing.exact, seek: target };
  });

  /** Whether the file can still be read, so the player can tell "file gone" apart from "cannot decode". */
  app.get<{ Params: { id: string } }>('/api/media/:id/available', { preHandler: requireUser }, async (request) => {
    const { abs } = loadFile(request.params.id, request.user!);
    try {
      await fs.promises.access(abs, fs.constants.R_OK);
    } catch {
      throw new HttpError(404, 'Media file is no longer available. Try rescanning the library.');
    }
    return { available: true };
  });

  // Preview pictures for the seek bar (made ahead of time in the background, Admin → Maintenance).
  // The sheets are small pictures, not video: they may come through the relay like artwork.
  app.get<{ Params: { id: string } }>('/api/media/:id/thumbnails', { preHandler: requireUser }, async (request) => {
    const { file } = loadFile(request.params.id, request.user!, undefined, true);
    const index = ctx.thumbnails.store.index(file.id, file);
    if (!index) return { ready: false };
    const version = thumbnailVersion(file);
    return { ready: true, ...index, urls: Array.from({ length: index.sheets }, (_, n) => `/api/media/${file.id}/thumbnails/${n}.jpg?v=${version}`) };
  });

  app.get<{ Params: { id: string; n: string } }>('/api/media/:id/thumbnails/:n.jpg', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { v } = z.object({ v: z.string().regex(/^\d+-\d+$/).optional(), cast: z.string().optional() }).strict().parse(request.query ?? {});
    const n = z.coerce.number().int().min(0).max(10_000).safeParse(request.params.n);
    const { file } = loadFile(request.params.id, request.user!, undefined, true);
    const version = thumbnailVersion(file);
    // An address from before the file changed: its pictures are gone.
    const sheet = n.success && (v === undefined || v === version) ? ctx.thumbnails.store.sheet(file.id, version, n.data) : null;
    if (!sheet) throw notFound('Preview picture');
    return reply.type('image/jpeg').header('Cache-Control', v ? 'private, max-age=31536000, immutable' : 'private, no-cache').send(fs.createReadStream(sheet));
  });

  app.get<{ Params: { id: string } }>('/api/media/:id/subtitles', { preHandler: requireUser }, async (request) => {
    const { file } = loadFile(request.params.id, request.user!);
    return subtitleList(file, request.user!);
  });

  app.get<{ Params: { id: string } }>('/api/subtitles/:id.vtt', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const id = parseId(request.params.id);
    const row = db
      .select({ s: subtitles, f: mediaFiles, root: libraries.path })
      .from(subtitles)
      .innerJoin(mediaFiles, eq(mediaFiles.id, subtitles.mediaFileId))
      .innerJoin(libraries, eq(libraries.id, mediaFiles.libraryId))
      .where(eq(subtitles.id, id))
      .get();
    if (!row || !canSeeFile(db, ctx.access.scope(request.user!), row.f.libraryId, row.f.id)) throw notFound('Subtitle');
    const abs = resolveMediaPath(row.root, row.s.path);
    if (!abs || !fs.existsSync(abs)) throw notFound('Subtitle');
    const { shift, cache } = subtitleShift(request.query, storedDelay(db, row.f.id, `ext-${row.s.id}`));
    const vtt = shiftVtt(await readSubtitleAsVtt(abs, row.s.format), shift);
    return reply.type('text/vtt; charset=utf-8').header('Cache-Control', cache).send(vtt);
  });

  app.get<{ Params: { id: string; index: string } }>('/api/media/:id/subtitles/:index.vtt', { preHandler: [requireUser, remoteGate] }, async (request, reply) => {
    const { file, abs } = loadFile(request.params.id, request.user!);
    const index = Number(request.params.index);
    const track = (file.subtitleTracks ?? []).find((t) => t.index === index);
    if (!Number.isInteger(index) || !track) throw notFound('Subtitle track');
    if (!track.textBased) throw new HttpError(415, 'Image-based subtitles (PGS/VobSub) cannot be shown in the browser without converting them, which Vidalune does not do. Use a text subtitle (SRT/ASS) instead.');
    // The file's other text subtitles come along in the same read of the file.
    const also = (file.subtitleTracks ?? []).filter((t) => t.textBased).map((t) => t.index);
    const { shift, cache } = subtitleShift(request.query, storedDelay(db, file.id, `emb-${index}`));
    const vtt = shiftVtt(await ctx.heavy.track(accountOf(request.user!), `subtitles:${file.id}`, () => ctx.subtitleExtractor.extract(file.id, file.mtimeMs, abs, index, { also, sizeBytes: file.size })), shift);
    return reply.type('text/vtt; charset=utf-8').header('Cache-Control', cache).send(vtt);
  });

  // The correction that makes a subtitle of this file (next to it or inside it) match the picture: kept with
  // the file, so it holds for everyone who watches it, on every device. 0 forgets it.
  app.put<{ Params: { id: string; key: string } }>('/api/media/:id/subtitles/:key/delay', { preHandler: requireUser }, async (request) => {
    const { delay } = delayBody.parse(request.body);
    const { file } = loadFile(request.params.id, request.user!, undefined, true);
    const key = /^(ext|emb)-(\d{1,9})$/.exec(request.params.key);
    if (!key) throw notFound('Subtitle');
    const n = Number(key[2]);
    const known =
      key[1] === 'ext'
        ? !!db.select({ id: subtitles.id }).from(subtitles).where(and(eq(subtitles.id, n), eq(subtitles.mediaFileId, file.id))).get()
        : (file.subtitleTracks ?? []).some((t) => t.index === n && t.textBased);
    if (!known) throw notFound('Subtitle');
    const where = and(eq(subtitleDelays.mediaFileId, file.id), eq(subtitleDelays.subtitleKey, request.params.key));
    if (delay === 0) db.delete(subtitleDelays).where(where).run();
    else
      db.insert(subtitleDelays)
        .values({ mediaFileId: file.id, subtitleKey: request.params.key, delaySec: delay, updatedAt: Date.now() })
        .onConflictDoUpdate({ target: [subtitleDelays.mediaFileId, subtitleDelays.subtitleKey], set: { delaySec: delay, updatedAt: Date.now() } })
        .run();
    return { delay };
  });

  app.get<{ Params: { size: string; file: string } }>('/api/images/:size/:file', { preHandler: requireUser }, async (request, reply) => {
    const { size, file } = request.params;
    if (!isValidImageRequest(size, file)) throw notFound('Image');
    // A picture from an episode here (TMDB has none of it): only for who may see that episode.
    const own = parseOwnStill(file);
    if (own) {
      const row = db.select({ libraryId: mediaFiles.libraryId }).from(mediaFiles).where(eq(mediaFiles.id, own.fileId)).get();
      if (!row || !canSeeFile(db, ctx.access.scope(request.user!), row.libraryId, own.fileId)) throw notFound('Image');
      const still = await ctx.stills.get(own.fileId, own.version, size);
      if (!still) throw notFound('Image');
      return reply.type('image/jpeg').header('Cache-Control', 'private, max-age=604800, immutable').send(fs.createReadStream(still));
    }
    // Pictures that are here already are free; new downloads from TMDB count per account, so one
    // account cannot fill the disk with made-up artwork. Browsing the whole catalog stays far below.
    if (!fs.existsSync(ctx.images.localPath(size, file)) && !imageDownloads.take(accountOf(request.user!))) {
      reply.header('Retry-After', '600');
      throw new HttpError(429, 'Too many new pictures. Try again later.');
    }
    const local = await ctx.images.get(size, file);
    if (!local) throw notFound('Image');
    const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.svg') ? 'image/svg+xml' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    return reply.type(type).header('Cache-Control', 'private, max-age=604800, immutable').send(fs.createReadStream(local));
  });
}
