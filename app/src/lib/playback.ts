import type { Quality, QualityInfo } from './quality';
import type { Api } from './api';
import { sameLanguage } from './subtitles';
import { firstInOrder } from './reconnect';

/** What the device's decoders report (see modules/vidalune-codecs). */
export interface Decoders {
  videoCodecs: string[];
  tenBitCodecs: string[];
  audioCodecs: string[];
  /** Surround formats the TV, soundbar or receiver behind the device takes untouched, with the most channels it takes. */
  passthrough?: Record<string, number>;
  hdr: boolean;
}

/** What the app tells the server it can play (POST /api/media/:id/playback). */
export interface PlaybackCaps {
  containers: string[];
  videoCodecs: string[];
  tenBitCodecs: string[];
  audioCodecs: string[];
  hdr: boolean;
  audioTrackSwitching: boolean;
  imageSubtitles: boolean;
  audioIndex?: number;
  /** Surround (5.1) when the server converts the audio; stereo when left out. */
  audioChannels?: 'stereo' | 'surround';
  /** The quality chosen on this device; Automatic when left out. */
  quality?: Quality;
}

/** Containers the app's player (Media3/ExoPlayer) reads, whatever the device. */
export const CONTAINERS = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'ts', 'avi'];

/** Without a decoder report: what every Android device decodes (in software if need be). */
const FALLBACK: Decoders = { videoCodecs: ['h264', 'vp8', 'vp9'], tenBitCodecs: [], audioCodecs: ['aac', 'mp3', 'opus', 'vorbis', 'flac'], hdr: false };

export function playbackCaps(decoders: Decoders | null, audioIndex?: number): PlaybackCaps {
  const d = decoders && decoders.videoCodecs.length ? decoders : FALLBACK;
  return {
    containers: CONTAINERS,
    videoCodecs: [...new Set(d.videoCodecs)],
    tenBitCodecs: [...new Set(d.tenBitCodecs)],
    audioCodecs: [...new Set([...d.audioCodecs, ...Object.keys(d.passthrough ?? {})])],
    hdr: d.hdr,
    audioTrackSwitching: true,
    // Image-based subtitles (PGS) are not shown by the app yet.
    imageSubtitles: false,
    ...(audioIndex !== undefined ? { audioIndex } : {}),
  };
}

/** Formats every Android device plays; asked for when playing the original file failed after all. */
const SAFE_AUDIO = ['aac', 'mp3', 'opus', 'vorbis', 'flac'];

/**
 * A second try after direct play failed on the device (its decoder list promised more than it
 * could do): the video stays as it is — Vidalune never transcodes it — but the server is asked to
 * repackage the file as MP4 and convert the audio, which fixes most failures.
 */
export function fallbackCaps(caps: PlaybackCaps): PlaybackCaps {
  return { ...caps, containers: ['mp4'], audioCodecs: caps.audioCodecs.filter((c) => SAFE_AUDIO.includes(c)), audioTrackSwitching: false };
}

/** The audio track that plays, when the device gets it as it is in the file (not converted by the server). */
function untouchedTrack(answer: Pick<PlaybackAnswer, 'decision' | 'file'>): AudioTrackInfo | null {
  if (answer.decision.engine !== 'direct' && !answer.decision.streamUrl.includes('copy=1')) return null;
  return answer.file.audioTracks.find((t) => t.index === answer.decision.audioIndex) ?? null;
}

/**
 * The format to have converted after all, because the track has more channels than the TV or soundbar
 * takes and the device has no decoder for it either: the player would show the picture without sound.
 */
export function beyondPassthrough(answer: Pick<PlaybackAnswer, 'decision' | 'file'>, decoders: Decoders | null): string | null {
  const track = untouchedTrack(answer);
  const most = track?.codec ? decoders?.passthrough?.[track.codec] : undefined;
  if (!track?.codec || most === undefined || decoders!.audioCodecs.includes(track.codec)) return null;
  return (track.channels ?? 0) > most ? track.codec : null;
}

/** Whether what plays goes to the TV or soundbar untouched: then the player cannot change its speed. */
export function passedThrough(answer: Pick<PlaybackAnswer, 'decision' | 'file'> | null, decoders: Decoders | null): boolean {
  const codec = answer ? untouchedTrack(answer)?.codec : null;
  return Boolean(codec && decoders?.passthrough?.[codec] !== undefined);
}

/** Dolby copied into a stream made by the server; when that does not play, it is asked for converted. */
export function copiesDolby(answer: Pick<PlaybackAnswer, 'decision' | 'file'>): boolean {
  const codec = answer.decision.engine !== 'direct' ? untouchedTrack(answer)?.codec : null;
  return codec === 'ac3' || codec === 'eac3';
}

/** The same formats without these audio codecs: the server converts them. */
export function withoutAudio(caps: PlaybackCaps, codecs: string[]): PlaybackCaps {
  return { ...caps, audioCodecs: caps.audioCodecs.filter((c) => !codecs.includes(c)) };
}

export interface AudioTrackInfo {
  index: number;
  codec: string | null;
  language: string | null;
  languageName?: string | null;
  channels: number | null;
  title: string | null;
  isDefault: boolean;
}

export interface SubtitleOption {
  key: string;
  kind: 'external' | 'embedded' | 'online';
  label: string;
  language: string | null;
  languageName: string | null;
  title: string | null;
  forced: boolean;
  isDefault: boolean;
  url: string;
  /** The sync correction saved for it, for everyone who watches the file with it (seconds, later is positive). */
  delay?: number;
  /** Where a new correction is saved. */
  delayUrl?: string;
}

/**
 * The short name of a subtitle beside the time in the TV player: its language (and "Forced"), never the
 * release name of a downloaded file, which pushed the buttons off the screen.
 */
export function captionLabel(s: Pick<SubtitleOption, 'label' | 'language' | 'languageName' | 'forced'>): string {
  const name = s.languageName || s.language || s.label;
  return [name, s.forced ? 'Forced' : null].filter(Boolean).join(' · ');
}

export interface PlaybackAnswer {
  decision: {
    engine: string;
    mode: 'direct' | 'remux' | 'transcode' | 'unsupported';
    streamUrl: string;
    optimized?: { id: number; profile: 'compat-720p' | 'compat-1080p' };
    compatible: boolean | 'unknown';
    /** 'range': seek in the file; 'restart': ask for a new stream from the new position. */
    seek: 'range' | 'restart';
    audioIndex: number | null;
    durationSec: number | null;
    /**
     * The same stream in short pieces (HLS), offered once the server knows the file's keyframes (or
     * when the video is converted): seeking stays in one stream instead of starting a new one.
     */
    hlsUrl?: string;
    /** Set by the app: this answer plays the pieces (`streamUrl` is the list), the live stream is `remuxUrl`. */
    hls?: boolean;
    remuxUrl?: string;
  };
  analysis: { mode: 'direct' | 'remux' | 'transcode' | 'unsupported'; problems: string[]; summary: string[] };
  file: { id: number; durationSec: number | null; audioTracks: AudioTrackInfo[] };
  subtitles: SubtitleOption[];
  /**
   * The server's direct addresses: `lan` is its own name on the home network (it only answers at
   * home). `atHome`: the server thinks this request came from its home network.
   */
  directPlayback?: { endpoints: DirectEndpoint[]; token: string; atHome?: boolean };
  /** The server can search subtitles online (OpenSubtitles, with its own key or through vidalune.com). */
  onlineSubtitles?: boolean;
  /** The quality chosen and what plays (an older server leaves it out). */
  quality?: QualityInfo;
}

export interface DirectEndpoint {
  type: 'lan' | 'public';
  url: string;
}

/**
 * The order to try the direct addresses in (all are asked at once; the earliest in the list that
 * answers wins). At home the home-network address goes first: it does not depend on the internet
 * connection. Away from home it goes last, so the public address wins at once instead of waiting
 * for an address that cannot answer there; it still plays when the public address does not answer.
 */
export function endpointOrder(endpoints: readonly DirectEndpoint[], atHome?: boolean): DirectEndpoint[] {
  if (atHome !== false) return [...endpoints];
  return [...endpoints.filter((e) => e.type !== 'lan'), ...endpoints.filter((e) => e.type === 'lan')];
}

/** None of the server's direct addresses answered (the server is off, its connection or address is gone). */
export class NoEndpointError extends Error {
  constructor() {
    super('No direct media endpoint is reachable.');
  }
}

/** Where a stream plays from: its address and the file time its time 0 stands for. */
export interface StreamStart {
  uri: string;
  /** Seconds into the file at which this stream begins (0 for direct play). */
  offset: number;
  /** Direct media origin/token when the control API was opened through the relay. */
  mediaBase?: string;
  mediaToken?: string;
}

/**
 * Plays the pieces when the server offers them for a stream that would otherwise restart on every
 * seek: the player then seeks in the list itself (like a file), and the pieces made stay on the server.
 */
export function withHls(answer: PlaybackAnswer): PlaybackAnswer {
  const d = answer.decision;
  if (!d.hlsUrl || d.seek !== 'restart' || d.hls) return answer;
  return { ...answer, decision: { ...d, streamUrl: d.hlsUrl, seek: 'range', hls: true, remuxUrl: d.streamUrl } };
}

/** Back to the live stream (the pieces did not play on this device). */
export function withoutHls(answer: PlaybackAnswer): PlaybackAnswer {
  const d = answer.decision;
  if (!d.hls || !d.remuxUrl) return answer;
  return { ...answer, decision: { ...d, streamUrl: d.remuxUrl, seek: 'restart', hls: false, hlsUrl: undefined, remuxUrl: undefined } };
}

function withParam(url: string, key: string, value: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
}

/**
 * The stream for a position. Direct play reads the file (the player seeks itself); a remux stream
 * begins at the keyframe before `at`, which the server tells, so positions are offset by it.
 */
export async function streamFrom(api: Api, answer: PlaybackAnswer, at: number, fetchImpl: typeof fetch = fetch, reached?: string): Promise<StreamStart> {
  let mediaBase: string | undefined;
  const mediaToken = answer.directPlayback?.token;
  // The address that answered for this playback before (a seek restarts the stream): not asked
  // again, so a seek does not wait for an address that does not answer (up to 4 s each).
  if (answer.directPlayback && reached && answer.directPlayback.endpoints.some((e) => new URL(e.url).origin === reached)) mediaBase = reached;
  else if (answer.directPlayback) {
    if (!mediaToken || !answer.directPlayback.endpoints.length) throw new NoEndpointError();
    // All addresses are asked at once (one that does not answer costs up to 4 s); the earliest in the list wins.
    let needsRemote = false;
    const found = await firstInOrder(endpointOrder(answer.directPlayback.endpoints, answer.directPlayback.atHome), async (endpoint) => {
      const probe = new URL(`/api/media/${answer.file.id}/stream`, endpoint.url);
      if (answer.decision.optimized) probe.searchParams.set('optimized', String(answer.decision.optimized.id));
      probe.searchParams.set('cast', mediaToken);
      const response = await fetchImpl(probe, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
      if (response.status === 402) needsRemote = true;
      return response.ok;
    });
    if (!found) {
      console.info('connection_mode=failed');
      if (needsRemote) throw new Error('Remote access is required to play this file away from home.');
      throw new NoEndpointError();
    }
    mediaBase = new URL(found.url).origin;
    console.info(`connection_mode=direct_${found.type}`);
  }
  const directUrl = (path: string) => {
    if (!mediaBase || !mediaToken) return api.url(path);
    const url = new URL(path, `${mediaBase}/`);
    url.searchParams.set('cast', mediaToken);
    return url.toString();
  };
  const base = answer.decision.streamUrl;
  if (answer.decision.seek !== 'restart' || at <= 0) return { uri: directUrl(base), offset: 0, ...(mediaBase && mediaToken ? { mediaBase, mediaToken } : {}) };
  const optimized = answer.decision.optimized?.id;
  const r = await api.get<{ start: number; seek: number }>(`/api/media/${answer.file.id}/keyframe?t=${at.toFixed(3)}${optimized ? `&optimized=${optimized}` : ''}`);
  return { uri: directUrl(withParam(base, 'start', r.seek.toFixed(3))), offset: r.start, ...(mediaBase && mediaToken ? { mediaBase, mediaToken } : {}) };
}

/** A subtitle's address for a stream that begins `offset` seconds into the file. */
export function subtitleUrl(api: Api, option: SubtitleOption, offset: number, media?: { baseUrl: string; token: string }): string {
  const url = media ? new URL(option.url, `${media.baseUrl}/`) : new URL(api.url(option.url));
  if (offset > 0) url.searchParams.set('offset', offset.toFixed(3));
  // The subtitle comes as it is: the player shifts it by its saved correction itself (savedDelay).
  url.searchParams.set('delay', '0');
  if (media) url.searchParams.set('cast', media.token);
  return url.toString();
}

/** The correction a subtitle starts with: the one saved for it, else none. */
export function savedDelay(option: SubtitleOption | null | undefined): number {
  return typeof option?.delay === 'number' && Number.isFinite(option.delay) ? option.delay : 0;
}

/**
 * Where the correction of a subtitle is saved (for everyone who watches the file with it): the address the
 * server gives with it, or for a fetched subtitle from an older server the one that follows from its file.
 */
export function delayPath(option: SubtitleOption | null | undefined): string | null {
  if (!option) return null;
  if (option.delayUrl) return option.delayUrl;
  if (option.kind !== 'online') return null;
  const id = /\/online-subtitles\/(\d+)\.vtt/.exec(option.url)?.[1];
  return id ? `/api/online-subtitles/${id}/delay` : null;
}

/** The server's direct address for a stream, with the token that opens it there. */
export interface MediaEndpoint {
  baseUrl: string;
  token: string;
}

/**
 * How a subtitle is fetched: from the direct address when the stream has one (`null`: it has none, so
 * through the API). While the stream's address is still being found (`undefined`) nothing yet: through
 * the API it would go via vidalune.com, which refuses subtitles just like video, and the player said
 * the subtitle could not be loaded while it was only starting.
 */
export function subtitleRequest(api: Api, option: SubtitleOption, endpoint: MediaEndpoint | null | undefined): { url: string; headers: Record<string, string> } | null {
  if (endpoint === undefined) return null;
  return { url: subtitleUrl(api, option, 0, endpoint ?? undefined), headers: endpoint ? {} : api.headers() };
}

/**
 * Which of the player's audio tracks is the file's audio track `index` (ffprobe numbering). The
 * player lists a file's audio tracks in the same order, so the position among them matches.
 */
export function playerAudioPosition(tracks: AudioTrackInfo[], index: number | null): number {
  if (index === null) return -1;
  return [...tracks].sort((a, b) => a.index - b.index).findIndex((t) => t.index === index);
}

/**
 * The audio track to start in for the language last chosen (or the account's language): the track
 * already playing when it has that language, else the default or first one in it. Undefined when the
 * file has no track in that language, or the one playing is already right.
 */
export function preferredAudio(tracks: AudioTrackInfo[], language: string | null | undefined, current: number | null): number | undefined {
  const inLanguage = tracks.filter((t) => sameLanguage(t.language, language));
  if (!inLanguage.length || inLanguage.some((t) => t.index === current)) return undefined;
  return (inLanguage.find((t) => t.isDefault) ?? inLanguage[0]!).index;
}

/**
 * Where playback resumes, or null to start from the beginning: from 30 seconds in, and not in the
 * last part (the last 15 seconds or 10 %, where the credits usually are) — as on the website, so
 * continuing an episode never lands in its credits and the "next episode" card.
 */
export function resumePoint(progress: { positionSec: number; durationSec: number; completed?: boolean } | null | undefined): number | null {
  if (!progress || progress.completed || progress.positionSec < 30) return null;
  if (progress.durationSec > 0 && (progress.durationSec - progress.positionSec < 15 || progress.positionSec / progress.durationSec >= 0.9)) return null;
  return progress.positionSec;
}

/** How far before the end a stream may stop and still count as the end of the file. */
const END_MARGIN_SEC = 30;

/**
 * What the player reporting "played to the end" means:
 * - `ignore`: no stream is playing yet. A player without a video (it exists before the video is
 *   loaded) reports its end straight away; that is not the end of the episode.
 * - `resume`: the stream broke off long before the end (a dropped connection, a stalled server):
 *   playback continues from there instead of offering the next episode and marking it watched.
 * - `end`: the real end of the file.
 */
export function endOfStream(streamReady: boolean, position: number, duration: number): 'ignore' | 'resume' | 'end' {
  if (!streamReady) return 'ignore';
  return duration > 0 && position < duration - END_MARGIN_SEC ? 'resume' : 'end';
}

/** Attempts to continue a stream that broke off, counted per spot in the file. */
export interface Retries {
  at: number;
  count: number;
  /** When it first broke off at this spot (ms). */
  since: number;
}

export const NO_RETRIES: Retries = { at: -1, count: 0, since: 0 };

/** After the quick attempts: how often to try again while the connection is gone, and for how long. */
export const RECONNECT_MS = 5000;
export const RECONNECT_FOR_MS = 10 * 60_000;

/**
 * Whether playback may continue once more at `position`, and after how long. The first three
 * attempts at the same spot (within 10 seconds) go at once; after that the connection is probably
 * gone (the internet fell away, the server restarts), so it tries every 5 seconds, for 10 minutes
 * from the first break at that spot. A new spot starts counting again. A stream that keeps failing
 * at one place is reported in the end instead of being restarted forever.
 */
export function retryAt(previous: Retries, position: number, now = Date.now()): { retries: Retries; allowed: boolean; delayMs: number } {
  const same = Math.abs(position - previous.at) < 10;
  const count = same ? previous.count + 1 : 1;
  const since = same ? previous.since : now;
  const retries = { at: position, count, since };
  if (count <= 3) return { retries, allowed: true, delayMs: 0 };
  return { retries, allowed: now - since < RECONNECT_FOR_MS, delayMs: RECONNECT_MS };
}

/**
 * Whether the picture is still loading. The player's own status can stay on "loading" after a
 * buffering pause or a seek on some Android devices while the video already plays again: time that
 * moves forward while playing means it is not loading, whatever the status says.
 */
export function stillLoading(statusLoading: boolean, previousTime: number, time: number, playing: boolean): boolean {
  if (!statusLoading) return false;
  return !(playing && time > previousTime + 0.05);
}

/**
 * Every file of a title could not be read (empty, cut off by a failed download, damaged): nothing
 * can play it, converted or not, so the title page says so instead of offering Play.
 */
export function noReadableFile(files: { videoCodec?: string | null; probeError?: string | null }[]): boolean {
  return files.length > 0 && files.every((f) => Boolean(f.probeError) && !f.videoCodec);
}
