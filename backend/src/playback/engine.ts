import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Language } from '../i18n/index.js';
import type { mediaFiles } from '../db/schema.js';

export type MediaFileRow = typeof mediaFiles.$inferSelect;

/** What the client reports it can decode (from HTMLMediaElement.canPlayType on the frontend). */
export interface ClientCapabilities {
  containers?: string[];
  videoCodecs?: string[];
  audioCodecs?: string[];
  /** Codecs the client also decodes at 10-bit (e.g. HEVC Main10, VP9 profile 2, AV1). */
  tenBitCodecs?: string[];
  /** Whether the client's screen reports HDR (dynamic-range: high). */
  hdr?: boolean;
  /**
   * The player switches between a file's audio tracks itself (the Vidalune app). Browsers cannot, so
   * for them another audio track means a remux.
   */
  audioTrackSwitching?: boolean;
  /** The player shows image-based subtitles (PGS, VobSub) from the file itself (the Vidalune app). */
  imageSubtitles?: boolean;
}

/** Per-request playback wishes, e.g. an audio track the browser cannot switch to by itself. */
export interface PlaybackOptions {
  /** ffprobe stream index of the wanted audio track. */
  audioIndex?: number;
  /** Channel layout for converted audio: stereo downmix or up to 5.1 surround. */
  audioChannels?: 'stereo' | 'surround';
  /** Make dialogue clearer (center channel emphasis for surround sources, speech EQ for stereo). */
  boostVoices?: boolean;
  /** Even out loud and quiet scenes (dynamic range compression, "night mode"). */
  levelVolume?: boolean;
  /** false: Dolby audio is converted even when the device plays it (a smaller size, or a TV that must say so first). */
  passDolby?: boolean;
  /** Language for the reasons and notes in the decision. */
  lang?: Language;
}

export type AudioMode = 'normal' | 'voices' | 'night';

/** The processing an account's audio mode asks for. */
export function audioModeOptions(mode: AudioMode): Pick<PlaybackOptions, 'boostVoices' | 'levelVolume'> {
  return { boostVoices: mode !== 'normal', levelVolume: mode === 'night' };
}

/** True when the listener asked for audio processing that needs the audio to be converted. */
export function wantsAudioProcessing(options: PlaybackOptions): boolean {
  return Boolean(options.boostVoices || options.levelVolume);
}

export interface PlaybackDecision {
  engine: string;
  streamUrl: string;
  /** A stored copy selected because the source needs live video transcoding on this device. */
  optimized?: { id: number; profile: 'compat-720p' | 'compat-1080p' };
  /** Whether the client is expected to decode the file; 'unknown' when it did not report capabilities. */
  compatible: boolean | 'unknown';
  reasons: string[];
  /**
   * 'range': the stream supports HTTP range requests, the browser seeks by itself.
   * 'restart': the stream is generated live; to seek, the client requests it again with ?start=.
   */
  seek: 'range' | 'restart';
  /** ffprobe stream index of the audio track that will be heard (null = none / browser default). */
  audioIndex: number | null;
  /** Human-readable note shown in the player, e.g. that audio is converted. */
  note: string | null;
  durationSec: number | null;
  /**
   * The same in short pieces (HLS) for players that play those (the website): seeking loads another
   * piece instead of a new stream. Absent for files the browser plays as they are.
   */
  hlsUrl?: string;
  /** HDR video converted to SDR with tone mapping (colours right on any screen). */
  toneMapped?: boolean;
}

/** The audio track a browser plays by default: the one flagged default, otherwise the first. */
export function defaultAudioIndex(file: MediaFileRow): number | null {
  const tracks = file.audioTracks ?? [];
  return (tracks.find((t) => t.isDefault) ?? tracks[0])?.index ?? null;
}

/**
 * A strategy for delivering media to a client.
 *
 * Engines: DirectPlayEngine (original file, range requests) and RemuxEngine (video copied, audio
 * converted to AAC when needed, streamed as fragmented MP4). A future full TranscodingEngine
 * (FFmpeg with CPU, NVENC, Quick Sync, VAAPI/AMF) plugs into the same registry.
 */
export interface PlaybackEngine {
  readonly id: string;
  decide(file: MediaFileRow, caps: ClientCapabilities, options?: PlaybackOptions): PlaybackDecision | null;
  serve(request: FastifyRequest, reply: FastifyReply, file: MediaFileRow, absolutePath: string): Promise<FastifyReply>;
}

/** Hardware acceleration backends a future transcoder will support. Not hard-coded to any GPU. */
export type HardwareAcceleration = 'none' | 'nvenc' | 'qsv' | 'vaapi' | 'amf' | 'videotoolbox';

export class PlaybackRegistry {
  private engines: PlaybackEngine[] = [];

  register(engine: PlaybackEngine): void {
    this.engines.push(engine);
  }

  get(id: string): PlaybackEngine | undefined {
    return this.engines.find((e) => e.id === id);
  }

  /**
   * The first engine (in registration order) whose decision is expected to play wins. When none
   * is, the first decision is returned so the client can show why the file will not play.
   */
  decide(file: MediaFileRow, caps: ClientCapabilities, options: PlaybackOptions = {}): PlaybackDecision | null {
    let fallback: PlaybackDecision | null = null;
    for (const engine of this.engines) {
      const d = engine.decide(file, caps, options);
      if (!d) continue;
      if (d.compatible !== false) return d;
      fallback ??= d;
    }
    return fallback;
  }
}
