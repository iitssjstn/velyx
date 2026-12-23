import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createLogger } from '../logger.js';
import { COPYABLE_VIDEO, videoSupport } from './compatibility.js';
import { requestLanguage, tr } from '../i18n/index.js';
import { defaultAudioIndex, wantsAudioProcessing, type ClientCapabilities, type MediaFileRow, type PlaybackDecision, type PlaybackEngine, type PlaybackOptions } from './engine.js';
import { LOCAL_ONLY } from './local-input.js';
import { heightQuery, parseHeight, scaledEncode, type QualityLevel } from './quality.js';
import { encodeFor } from './transcode.js';

const log = createLogger('remux');

/**
 * Dolby Digital (Plus): handed over untouched to a device that says it plays it, so a soundbar or
 * receiver gets the original surround sound (Atmos included) instead of a conversion.
 */
export const DOLBY_AUDIO = new Set(['ac3', 'eac3']);
/** Audio codecs that can be copied into MP4 when the device decodes them; everything else becomes AAC. */
const COPYABLE_AUDIO = new Set(['aac', 'mp3', ...DOLBY_AUDIO]);

const MAX_PROCESSES = 6;
/** A seek never lands more than this after the target (a few keyframe intervals); further means a misread. */
const MAX_LANDING_AFTER_TARGET_SEC = 10;

export interface RemuxPlan {
  audioIndex: number | null;
  copyAudio: boolean;
  /** The copied audio is Dolby: the MP4 needs its header written later (see remuxArgs). */
  dolby?: boolean;
  /** Output channels when converting (2 = stereo, 6 = 5.1). */
  channels?: number;
  /** Source channel count of the selected track (used to pick the right filters). */
  sourceChannels?: number | null;
  boostVoices?: boolean;
  levelVolume?: boolean;
}

/** Output channel count for converted audio. Surround keeps up to 5.1; 7.1 is folded down to 5.1. */
export function outputChannels(sourceChannels: number | null | undefined, mode: 'stereo' | 'surround' = 'stereo'): number {
  if (mode === 'stereo') return 2;
  return (sourceChannels ?? 2) >= 6 ? 6 : 2;
}

/**
 * FFmpeg audio filter chain for the requested processing ("Boost voices" and
 * volume levelling). Every chain first normalises the channel layout, so it works for 5.1, 5.1(side),
 * 7.1 and stereo sources alike.
 */
export function audioFilters(plan: RemuxPlan): string {
  // Fill gaps / drop overlaps in the source audio timestamps. Browsers play audio samples back to
  // back and ignore timestamp jumps, so without this every gap makes the sound run ahead of the picture.
  const filters: string[] = ['aresample=async=1'];
  const channels = plan.channels ?? 2;
  const multichannel = (plan.sourceChannels ?? 2) >= 3;
  if (plan.boostVoices) {
    if (multichannel && channels === 2) {
      // Downmix with the dialogue (center) channel emphasised.
      filters.push('aformat=channel_layouts=5.1', 'pan=stereo|FL=0.9*FC+0.55*FL+0.4*BL|FR=0.9*FC+0.55*FR+0.4*BR');
    } else if (multichannel && channels === 6) {
      filters.push('aformat=channel_layouts=5.1', 'pan=5.1|FL=0.7*FL|FR=0.7*FR|FC=FC|LFE=0.7*LFE|BL=0.7*BL|BR=0.7*BR');
    } else {
      // Stereo source: lift the speech band, tame rumble.
      filters.push('equalizer=f=2500:t=q:w=1.2:g=4', 'equalizer=f=120:t=q:w=1:g=-3');
    }
  }
  if (plan.levelVolume) filters.push('dynaudnorm=f=250:g=15:m=8');
  return filters.join(',');
}

/** Which audio track to deliver and whether it must be converted (for any stream built by FFmpeg). */
export function planAudio(file: MediaFileRow, caps: ClientCapabilities, options: PlaybackOptions = {}): RemuxPlan {
  const tracks = file.audioTracks ?? [];
  const wanted = options.audioIndex !== undefined ? tracks.find((t) => t.index === options.audioIndex) : undefined;
  const audioIndex = wanted?.index ?? defaultAudioIndex(file);
  const track = tracks.find((t) => t.index === audioIndex);
  const codec = track?.codec ?? null;
  const processing = wantsAudioProcessing(options);
  const dolby = Boolean(codec && DOLBY_AUDIO.has(codec));
  const copyAudio =
    !processing && Boolean(codec && COPYABLE_AUDIO.has(codec) && (caps.audioCodecs ?? ['aac', 'mp3']).includes(codec)) && !(dolby && options.passDolby === false);
  return {
    audioIndex,
    copyAudio,
    ...(copyAudio && dolby ? { dolby } : {}),
    channels: outputChannels(track?.channels, options.audioChannels),
    sourceChannels: track?.channels ?? null,
    boostVoices: Boolean(options.boostVoices),
    levelVolume: Boolean(options.levelVolume),
  };
}

/**
 * Plans a remux: which audio track to deliver and whether it must be converted.
 * Returns null when the video itself is not playable (that needs a full video transcode).
 */
export function planRemux(file: MediaFileRow, caps: ClientCapabilities, options: PlaybackOptions = {}): RemuxPlan | null {
  if (!file.videoCodec || !COPYABLE_VIDEO.has(file.videoCodec)) return null;
  const reported = Boolean(caps.videoCodecs?.length);
  const video = videoSupport(file, caps);
  if (video.ok === false) return null;
  if (!reported && file.videoCodec !== 'h264') return null;
  return planAudio(file, caps, options);
}

/** The query of a stream URL that carries the audio plan (read back by RemuxEngine.serve). */
export function planQuery(plan: RemuxPlan): string {
  return plan.audioIndex === null
    ? '?audio=none'
    : `?audio=${plan.audioIndex}${plan.copyAudio ? '&copy=1' : `&ch=${plan.channels ?? 2}${plan.boostVoices ? '&voice=1' : ''}${plan.levelVolume ? '&level=1' : ''}`}`;
}

/** How FFmpeg re-encodes the video when it is transcoded instead of copied. */
export interface VideoEncode {
  /** Global options, before the input (e.g. the VAAPI device). */
  input: string[];
  /** Encoder, filters and rate control. */
  output: string[];
}

/** Builds the FFmpeg arguments: copy video, copy or convert one audio track, write fragmented MP4 to stdout. */
export function remuxArgs(input: string, videoCodec: string | null, plan: RemuxPlan, start: number, encode: VideoEncode | null = null): string[] {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error'];
  if (encode) args.push(...encode.input);
  // Seek to the keyframe at or before `start`. -noaccurate_seek makes the (converted) audio start at
  // that same keyframe instead of exactly at `start`, so both streams begin together; the player learns
  // the real starting point from seekLanding().
  if (start > 0) args.push('-noaccurate_seek', '-ss', start.toFixed(3));
  args.push('-fflags', '+genpts', ...LOCAL_ONLY, '-i', input, '-map', '0:v:0');
  if (plan.audioIndex !== null) args.push('-map', `0:${plan.audioIndex}`);
  if (encode) args.push(...encode.output);
  else {
    args.push('-c:v', 'copy');
    if (videoCodec === 'hevc') args.push('-tag:v', 'hvc1');
  }
  if (plan.audioIndex !== null) {
    if (plan.copyAudio) args.push('-c:a', 'copy');
    else {
      const channels = plan.channels ?? 2;
      args.push('-af', audioFilters(plan));
      args.push('-c:a', 'aac', '-ac', String(channels), '-b:a', channels > 2 ? '384k' : '192k');
    }
  }
  args.push(
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-max_muxing_queue_size',
    '2048',
    '-f',
    'mp4',
    '-movflags',
    // Copied Dolby: FFmpeg only knows what to write in the header once it has seen a packet
    // (delay_moov). That would also turn on edit lists, which shift the stream's times: off, so the
    // stream begins exactly where it does with other audio.
    `frag_keyframe+empty_moov+default_base_moof${plan.dolby ? '+delay_moov' : ''}`,
    ...(plan.dolby ? ['-use_editlist', '0'] : []),
    'pipe:1',
  );
  return args;
}

/** The audio plan in a stream address (as planQuery writes it, and vt=1 for converted video). */
export interface RemuxQuery {
  audio?: string;
  copy?: string;
  ch?: string;
  voice?: string;
  level?: string;
  vt?: string;
  /** A smaller picture for converted video (480, 720 or 1080), chosen in the player. */
  h?: string;
}

/** Reads the audio plan back from a stream address; an error message when it is not valid. */
export function parseRemuxQuery(file: MediaFileRow, q: RemuxQuery): { plan: RemuxPlan; level: QualityLevel | null } | { error: string } {
  const height = parseHeight(q.h);
  if ('error' in height) return height;
  // Only converted video can be made smaller.
  if (height.level && q.vt !== '1') return { error: 'Invalid quality.' };
  const tracks = file.audioTracks ?? [];
  let audioIndex: number | null;
  if (q.audio === 'none' || tracks.length === 0) audioIndex = null;
  else if (q.audio !== undefined) {
    const n = Number(q.audio);
    if (!Number.isInteger(n) || !tracks.some((t) => t.index === n)) return { error: 'Unknown audio track.' };
    audioIndex = n;
  } else audioIndex = defaultAudioIndex(file);
  // copy=1 comes from our own decision (the browser decodes this codec); it is only honoured for MP4-safe codecs.
  const track = tracks.find((t) => t.index === audioIndex);
  const codec = track?.codec ?? null;
  if (q.ch !== undefined && q.ch !== '2' && q.ch !== '6') return { error: 'Invalid channel count.' };
  const copyAudio = q.copy === '1' && Boolean(codec && COPYABLE_AUDIO.has(codec));
  return {
    plan: {
      audioIndex,
      copyAudio,
      ...(copyAudio && codec && DOLBY_AUDIO.has(codec) ? { dolby: true } : {}),
      // Never upmix: 5.1 only when the source has at least six channels.
      channels: q.ch === '6' ? outputChannels(track?.channels, 'surround') : 2,
      sourceChannels: track?.channels ?? null,
      boostVoices: q.voice === '1',
      levelVolume: q.level === '1',
    },
    level: height.level,
  };
}

/** The same plan written back as a query, in one fixed order (one HLS session per plan). */
export function remuxQueryKey(plan: RemuxPlan, vt: boolean, level: QualityLevel | null = null): string {
  return `${planQuery(plan)}${vt ? '&vt=1' : ''}${vt && level ? heightQuery(level) : ''}`;
}

/** Reads the first packet's presentation time (seconds) from FFmpeg framemd5 output. */
export function parseFramemd5Start(output: string): number | null {
  let tb: number | null = null;
  for (const line of output.split('\n')) {
    const m = /^#tb 0:\s*(\d+)\/(\d+)/.exec(line);
    if (m) tb = Number(m[1]) / Number(m[2]);
    else if (tb !== null && line && !line.startsWith('#')) {
      const pts = Number(line.split(',')[2]);
      return Number.isFinite(pts) ? Math.round(pts * tb * 1000) / 1000 : null;
    }
  }
  return null;
}

/**
 * Plays files whose video the browser can decode but whose audio (EAC3, AC3, DTS, TrueHD, …) or
 * container it cannot, and lets any browser switch audio tracks. The video stream is copied as-is
 * (almost no CPU); only the selected audio track is converted to AAC when the device does not play it. Output is
 * fragmented MP4 streamed live, so seeking restarts FFmpeg at the nearest keyframe.
 */
/** How many landings are kept (oldest go first). */
const MAX_LANDINGS = 500;

export class RemuxEngine implements PlaybackEngine {
  readonly id = 'remux';
  private readonly processes = new Set<ChildProcess>();
  /** Streams whose video is transcoded, by viewer and file (a new one for the same replaces the old). */
  private readonly transcodes = new Map<ChildProcess, string>();
  /** Landings found before (by file, its version and the time): asking again for the same is instant. */
  private readonly landings = new Map<string, number>();

  constructor(
    private readonly ffmpegPath: string,
    /** Video transcoding when the administrator turned it on (null: off). */
    private readonly transcoding: () => { encode: VideoEncode; maxStreams: number | null; toneMap?: boolean } | null = () => null,
    /** Videos converted elsewhere (HLS pieces): they count towards the same limit. */
    private readonly convertingElsewhere: () => number = () => 0,
  ) {}

  decide(file: MediaFileRow, caps: ClientCapabilities, options: PlaybackOptions = {}): PlaybackDecision | null {
    const plan = planRemux(file, caps, options);
    if (!plan) return null;
    const track = (file.audioTracks ?? []).find((t) => t.index === plan.audioIndex);
    const lang = options.lang ?? 'en';
    const extras = [plan.boostVoices ? tr(lang, 'voices boosted') : null, plan.levelVolume ? tr(lang, 'volume levelled') : null].filter(Boolean).join(', ');
    const target = `AAC ${plan.channels === 6 ? '5.1' : tr(lang, 'stereo')}`;
    const codec = track?.codec ? track.codec.toUpperCase() : tr(lang, 'Audio');
    const note =
      plan.audioIndex === null || plan.copyAudio
        ? null
        : extras
          ? tr(lang, '{codec} audio is converted to {target} ({extras}).', { codec, target, extras })
          : tr(lang, '{codec} audio is converted to {target}.', { codec, target });
    const query = planQuery(plan);
    return {
      engine: this.id,
      streamUrl: `/api/media/${file.id}/remux${query}`,
      hlsUrl: `/api/media/${file.id}/hls/index.m3u8${query}`,
      compatible: true,
      reasons: [],
      seek: 'restart',
      audioIndex: plan.audioIndex,
      note,
      durationSec: file.durationSec,
    };
  }

  /**
   * Where a stream requested with ?start=`target` really begins: the video keyframe FFmpeg lands on.
   * Found by running FFmpeg with the very same seek and reading the first packet's timestamp, so it
   * always matches the stream (demuxers differ in which keyframe they pick). Reading one packet is fast.
   * -start_at_zero counts from the file's start, like the subtitles and HLS pieces: files whose
   * timestamps do not begin at 0 (MPEG-TS recordings) otherwise gave a landing that was off by that
   * start, and the subtitles ran that far behind after a seek. Byte-seeking demuxers (MPEG-TS) can
   * land just after the target; the stream then really begins there, so that is what is returned.
   */
  seekLanding(absolutePath: string, target: number): Promise<number> {
    return this.findLanding(absolutePath, target).then((r) => r.start);
  }

  /**
   * seekLanding(), and whether the answer is exact. When FFmpeg cannot tell in time (a busy server, a NAS
   * waking up), the keyframes read ahead of time give the keyframe at or before the target; without
   * those the target itself is a guess (`exact: false`), so the player knows the subtitles may be off.
   */
  findLanding(absolutePath: string, target: number, keyframes?: number[] | null): Promise<{ start: number; exact: boolean }> {
    if (target <= 0) return Promise.resolve({ start: 0, exact: true });
    let version = '';
    try {
      const st = fs.statSync(absolutePath);
      version = `${st.size}:${st.mtimeMs}`;
    } catch {
      // Unreadable: FFmpeg reports it below.
    }
    const key = `${absolutePath}\0${version}\0${target.toFixed(3)}`;
    const known = version ? this.landings.get(key) : undefined;
    if (known !== undefined) return Promise.resolve({ start: known, exact: true });
    const args = ['-v', 'error', '-nostdin', '-noaccurate_seek', '-ss', target.toFixed(3), '-copyts', '-start_at_zero', ...LOCAL_ONLY, '-i', absolutePath, '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-f', 'framemd5', '-'];
    return new Promise((resolve) => {
      execFile(this.ffmpegPath, args, { timeout: 15000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        const landing = err ? null : parseFramemd5Start(String(stdout));
        if (landing === null) {
          log.warn(`Could not determine the seek position for ${absolutePath}${err ? `: ${err.message}` : ''}`);
          const before = keyframeAtOrBefore(keyframes, target);
          resolve(before === null ? { start: target, exact: false } : { start: before, exact: true });
          return;
        }
        // Far past the target is not a landing but a misread: keep the target then.
        const misread = landing > target + MAX_LANDING_AFTER_TARGET_SEC;
        const found = misread ? target : Math.max(0, landing);
        if (version && !misread) {
          if (this.landings.size >= MAX_LANDINGS) this.landings.delete(this.landings.keys().next().value!);
          this.landings.set(key, found);
        }
        resolve({ start: found, exact: !misread });
      });
    });
  }

  async serve(request: FastifyRequest, reply: FastifyReply, file: MediaFileRow, absolutePath: string): Promise<FastifyReply> {
    const q = request.query as RemuxQuery & { start?: string };
    const lang = requestLanguage(request);
    const parsed = parseRemuxQuery(file, q);
    if ('error' in parsed) return reply.code(400).send({ error: tr(lang, parsed.error) });
    let encode: VideoEncode | null = null;
    const key = `${request.user?.id ?? 0}:${file.id}`;
    if (q.vt === '1') {
      const t = this.transcoding();
      if (!t) return reply.code(403).send({ error: tr(lang, 'Video conversion is turned off on this server.') });
      // Seeking starts a new stream: the one it replaces stops first and does not count.
      for (const [child, k] of this.transcodes) if (k === key) child.kill('SIGKILL');
      const running = [...this.transcodes.values()].filter((k) => k !== key).length + this.convertingElsewhere();
      if (t.maxStreams !== null && running >= t.maxStreams) return reply.code(503).send({ error: tr(lang, 'The server is already converting {n} videos, its limit. Try again in a moment.', { n: t.maxStreams }) });
      const base = encodeFor(t.encode, file, t.toneMap === true);
      encode = parsed.level ? scaledEncode(base, parsed.level) : base;
    }
    const plan = parsed.plan;
    const start = q.start !== undefined ? Number(q.start) : 0;
    if (!Number.isFinite(start) || start < 0 || (file.durationSec && start > file.durationSec)) return reply.code(400).send({ error: tr(requestLanguage(request), 'Invalid start position.') });

    // Keep resource use bounded on small servers: drop the oldest remux when the limit is reached
    // (transcodes have their own, optional limit above).
    const remuxes = [...this.processes].filter((p) => !this.transcodes.has(p));
    if (!encode && remuxes.length >= MAX_PROCESSES) remuxes[0]?.kill('SIGKILL');

    const child = spawn(this.ffmpegPath, remuxArgs(absolutePath, file.videoCodec, plan, start, encode), { stdio: ['ignore', 'pipe', 'pipe'] });
    this.processes.add(child);
    if (encode) this.transcodes.set(child, key);
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => {
      if (stderr.length < 4000) stderr += c.toString();
    });
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    request.raw.on('close', stop);
    child.on('close', (code, signal) => {
      this.processes.delete(child);
      this.transcodes.delete(child);
      if (code && code !== 0 && signal === null) log.warn(`FFmpeg exited with code ${code} for ${absolutePath}: ${stderr.trim()}`);
    });
    child.on('error', (err) => {
      this.processes.delete(child);
      this.transcodes.delete(child);
      log.error(`Could not start FFmpeg (${this.ffmpegPath}): ${err.message}`);
    });

    reply.header('Content-Type', 'video/mp4');
    reply.header('Accept-Ranges', 'none');
    reply.header('Cache-Control', 'no-store');
    return reply.code(200).send(child.stdout);
  }

  /** Stops all running streams (used on shutdown). */
  stopAll(): void {
    for (const p of this.processes) p.kill('SIGKILL');
  }

  get activeStreams(): number {
    return this.processes.size;
  }

  /** Streams whose video is being transcoded right now. */
  get activeTranscodes(): number {
    return this.transcodes.size;
  }
}

/** The last keyframe at or before `target` (seconds from the file's start), or null when none is known. */
export function keyframeAtOrBefore(keyframes: number[] | null | undefined, target: number): number | null {
  if (!keyframes?.length) return null;
  let best: number | null = null;
  for (const t of keyframes) if (t <= target + 0.001 && (best === null || t > best)) best = t;
  return best;
}
