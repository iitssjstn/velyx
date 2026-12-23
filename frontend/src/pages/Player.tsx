import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { carryPosition, nextSwitch, switchLabel } from '../lib/streamSwitch';
import { QUALITIES, qualityName, qualityText } from '../lib/quality';
import { LONG_PAUSE_MS, savesOnLeave, watchedElsewhere } from '../lib/resumeGuard';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  AudioLines,
  Captions,
  Cast,
  ChevronDown,
  Check,
  Flag,
  Keyboard,
  Maximize,
  Maximize2,
  Minimize,
  MoreHorizontal,
  PictureInPicture2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  SkipForward,
  Square,
  TriangleAlert,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, ApiError, errorMessage, request } from '../lib/api';
import { detectCapabilities, isDolby, withoutDolby } from '../lib/codecs';
import { channelLabel, codecName, episodeCode, formatClock, imageUrl } from '../lib/format';
import { AUDIO_MODES, audioModeOf, audioModePrefs, getPrefs, normalizeLanguage, sameLanguage, setPrefs, usePrefs, type PlaybackPrefs } from '../lib/prefs';
import { addSeek, creditsPlaying, initialSubtitle, movieEndWindow, isTyping, onPlaybackEndpoint, preferredAudioIndex, SEEK_COMBINE_MS, selectDirectPlayback, skipAt, startPosition, subtitleDelayUrl, subtitleName, upNextStart, withParam, type EpisodeSegments, type LanguagePreferences, type PendingSeek, type SkipAction } from '../lib/player';
import type { EpisodeDetail, MediaFileInfo, MovieDetail, MovieSuggestion, PlaybackInfo, SubtitleOption } from '../lib/types';
import { defaultOnlineLanguage } from '../lib/online-subtitles';
import { ImproveSubtitles } from '../components/ImproveSubtitles';
import { OnlineSubtitles } from '../components/OnlineSubtitles';
import { SeekPreview } from '../components/SeekPreview';
import { toast } from '../components/Toast';
import { Spinner } from '../components/States';
import { SubtitleOverlay } from '../components/SubtitleOverlay';
import { CastSubtitleSettings } from '../components/CastSubtitleSettings';
import { PlaybackBadge, PlaybackUnavailable } from '../components/PlaybackDetails';
import { UpNext } from '../components/UpNext';
import { WatchThisToo } from '../components/WatchThisToo';
import { SegmentReport, reportFound } from '../components/SegmentReport';
import { useCast } from '../lib/cast';
import { currentLanguage, intlLocale, languageLabel, t, useT, type MessageKey } from '../i18n';

// The streaming library is large and only needed for some streams. It comes in its own file, asked
// for as soon as the player opens, so it is there by the time a stream needs it.
const loadHls = () => import('hls.js');
if (import.meta.env.MODE !== 'test') void loadHls().catch(() => undefined);

const SAVE_INTERVAL_MS = 10_000;
const HIDE_CONTROLS_MS = 3000;
const STALL_HINT_MS = 20_000;
/** The picture counts as moving when its time changed this recently. */
const MOVING_WITHIN_MS = 1500;
/** HTMLMediaElement.HAVE_FUTURE_DATA: enough is loaded to play on. */
const HAVE_FUTURE_DATA = 3;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SHORTCUTS: Array<[string, MessageKey]> = [
  ['Space / K', 'player.shortcuts.playPause'],
  ['← / J', 'player.shortcuts.back'],
  ['→ / L', 'player.shortcuts.forward'],
  ['↑ / ↓', 'player.shortcuts.volume'],
  ['M', 'player.shortcuts.mute'],
  ['F', 'player.shortcuts.fullscreen'],
  ['I', 'player.shortcuts.minimize'],
  ['C', 'player.shortcuts.nextSubtitle'],
  ['S', 'player.shortcuts.skip'],
  ['N', 'player.shortcuts.nextEpisode'],
  ['0–9', 'player.shortcuts.jump'],
  ['?', 'player.shortcuts.help'],
  ['Esc', 'player.shortcuts.escape'],
];
/** Only Safari exposes HTMLMediaElement.audioTracks by default; elsewhere the server switches tracks. */
const NATIVE_AUDIO_SWITCHING = typeof HTMLMediaElement !== 'undefined' && 'audioTracks' in HTMLMediaElement.prototype;

interface LoadedItem {
  kind: 'movie' | 'episode';
  id: number;
  title: string;
  subtitle: string | null;
  backHref: string;
  backdrop: string | null;
  poster: string | null;
  /** The series' backdrop (behind the Next episode card when the next episode has no picture). */
  showBackdrop: string | null;
  files: MediaFileInfo[];
  progress: MovieDetail['progress'];
  next: EpisodeDetail['next'];
  segments: EpisodeSegments | null;
}

async function loadItem(kind: string, id: number): Promise<LoadedItem> {
  if (kind === 'movie') {
    const m = await api.get<MovieDetail>(`/api/movies/${id}`);
    return { kind: 'movie', id, title: m.title, subtitle: m.year ? String(m.year) : null, backHref: `/movies/${id}`, backdrop: m.backdropPath, poster: m.posterPath, showBackdrop: null, files: m.files, progress: m.progress, next: null, segments: m.segments ?? null };
  }
  const e = await api.get<EpisodeDetail>(`/api/episodes/${id}`);
  return {
    kind: 'episode',
    id,
    title: e.showTitle,
    subtitle: `${episodeCode(e.seasonNumber, e.episodeNumber)}${e.title ? ` — ${e.title}` : ''}`,
    backHref: `/shows/${e.showId}?season=${e.seasonNumber}`,
    backdrop: e.stillPath ?? e.showBackdropPath,
    poster: e.showPosterPath,
    showBackdrop: e.showBackdropPath,
    files: e.files,
    progress: e.progress,
    next: e.next,
    segments: e.segments ?? null,
  };
}

/** Asks the server where a live stream for `target` will really begin (the keyframe FFmpeg lands on). */
/**
 * How this browser plays HLS: with hls.js through Media Source Extensions (most browsers), natively
 * (Safari), or not at all (then the live stream is used).
 */
const HLS_SUPPORT: 'mse' | 'native' | null = (() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const w = window as unknown as { MediaSource?: { isTypeSupported?: unknown }; ManagedMediaSource?: unknown };
  if (typeof w.MediaSource?.isTypeSupported === 'function' || w.ManagedMediaSource) return 'mse';
  return document.createElement('video').canPlayType('application/vnd.apple.mpegurl') ? 'native' : null;
})();

/** How long to wait for the keyframe before starting the stream at the asked time itself. */
export const LOCATE_TIMEOUT_MS = 4000;
/** How long a late answer is still awaited (the clock and subtitles are corrected when it comes). */
export const LOCATE_LATE_MS = 60000;

export interface StreamStart {
  /** Where the stream really begins in the file (its time 0). */
  offset: number;
  /** What the stream is requested with (&start=). */
  seek: number;
  /** The server took too long: `offset` is a guess (the asked time); this gives the real start once known. */
  late?: Promise<number>;
}

export async function locateStart(fileId: number, target: number, optimizationId?: number): Promise<StreamStart> {
  // A busy server must not keep the player waiting: the stream can start at the time itself. The
  // answer is still awaited then, because the stream really begins at the keyframe before the time
  // (up to a few seconds earlier), and the subtitles would run that far ahead.
  const answer = request<{ start: number; seek: number }>('GET', `/api/media/${fileId}/keyframe?t=${target.toFixed(3)}${optimizationId ? `&optimized=${optimizationId}` : ''}`, undefined, { signal: AbortSignal.timeout(LOCATE_LATE_MS) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), LOCATE_TIMEOUT_MS);
  });
  try {
    const r = await Promise.race([answer, tooLong]);
    if (r !== 'late') return { offset: r.start, seek: r.seek };
    return { offset: target, seek: target, late: answer.then((a) => a.start, () => target) };
  } catch {
    return { offset: target, seek: target };
  } finally {
    clearTimeout(timer);
  }
}

/** Minimal typing for the (not yet universal) HTMLMediaElement.audioTracks API. */
interface BrowserAudioTrack {
  id: string;
  label: string;
  language: string;
  enabled: boolean;
}
type AudioTrackList = { length: number; [index: number]: BrowserAudioTrack; addEventListener?: (t: string, cb: () => void) => void };

function saveProgress(item: LoadedItem, position: number, duration: number, keepalive = false) {
  if (!duration || !Number.isFinite(duration)) return;
  const body = JSON.stringify({ [item.kind === 'movie' ? 'movieId' : 'episodeId']: item.id, positionSec: Math.floor(position), durationSec: Math.floor(duration) });
  // keepalive lets the request finish when the page is being closed or navigated away from.
  return fetch('/api/progress', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body, keepalive }).catch(() => undefined);
}

export interface PlayerProps {
  kind: 'movie' | 'episode';
  id: number;
  /** Query string the item was started with (?t=, ?file=). */
  search: string;
  /** Shown as a small floating player while the user browses Vidalune. */
  mini: boolean;
  onMinimize: (backHref: string | undefined) => void;
  onRestore: () => void;
  onClose: (backHref: string | undefined) => void;
  /** Plays another item in this same player (next episode). */
  onPlayItem: (kind: 'movie' | 'episode', id: number) => void;
  /** Whether a Chromecast plays this title: leaving the page then keeps the cast bar. */
  onCasting?: (active: boolean) => void;
}

/**
 * The video player. One instance (and one <video> element) is kept alive by PlayerHost while an
 * item plays; minimizing only changes the layout, so the stream, position and tracks carry on.
 */
export default function Player({ kind, id, search, mini, onMinimize, onRestore, onClose, onPlayItem, onCasting }: PlayerProps) {
  // Re-renders the player (never remounts it) when the interface language changes.
  useT();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const qc = useQueryClient();
  const prefs = usePrefs();

  const item = useQuery({ queryKey: ['play-item', kind, id], queryFn: () => loadItem(kind, id), gcTime: 0, staleTime: Infinity });
  // Account-wide language preferences; this browser's older local preferences fill any gaps.
  const accountPrefs = useQuery({ queryKey: ['account-prefs'], queryFn: () => api.get<LanguagePreferences>('/api/account/preferences'), staleTime: 5 * 60_000 });
  const langPrefs = useRef<LanguagePreferences>({ audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' });
  if (accountPrefs.data) langPrefs.current = accountPrefs.data;
  const prefsReady = !accountPrefs.isLoading;
  const fileParam = Number(params.get('file'));
  const file = item.data?.files.find((f) => f.id === fileParam) ?? item.data?.files[0];

  // Audio track to ask the server for. null = not decided yet, undefined = the file's default.
  const [audioChoice, setAudioChoice] = useState<number | undefined | null>(null);
  useEffect(() => {
    // The language of the track last chosen goes first, then the one in the account's settings.
    if (file && audioChoice === null && prefsReady) setAudioChoice(preferredAudioIndex(file.audioTracks, getPrefs().audioLanguage || langPrefs.current.audioLanguage, NATIVE_AUDIO_SWITCHING));
  }, [file, audioChoice, prefsReady]);

  const audioPrefs = { audioChannels: prefs.audioOutput, boostVoices: prefs.boostVoices, levelVolume: prefs.levelVolume };
  const optimizationIds = useRef(new Map<number, number>());
  // The file whose original Dolby track did not play here: the server converts its audio instead.
  const [dolbyFailedFor, setDolbyFailedFor] = useState<number | null>(null);
  const convertDolby = Boolean(file) && dolbyFailedFor === file?.id;
  const playbackKey = ['playback', file?.id, audioChoice, audioPrefs.audioChannels, audioPrefs.boostVoices, audioPrefs.levelVolume, prefs.quality, convertDolby];
  const playback = useQuery({
    queryKey: playbackKey,
    enabled: Boolean(file) && audioChoice !== null,
    gcTime: 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const optimizationId = optimizationIds.current.get(file!.id);
      const answer = await api.post<PlaybackInfo>(`/api/media/${file!.id}/playback`, {
        ...withoutDolby(detectCapabilities(), convertDolby),
        ...audioPrefs,
        // This browser's quality: Automatic lets the server decide (the original at home).
        quality: prefs.quality,
        ...(audioChoice !== undefined && audioChoice !== null ? { audioIndex: audioChoice } : {}),
        ...(optimizationId ? { optimizationId } : {}),
      });
      if (answer.decision.optimized) optimizationIds.current.set(file!.id, answer.decision.optimized.id);
      else optimizationIds.current.delete(file!.id);
      return selectDirectPlayback(answer, window.location.origin);
    },
  });

  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  /** The note while the player changes to a new stream (voices, audio track, a seek that restarts it). */
  const [switching, switchEvent] = useReducer(nextSwitch, null);
  // The new stream plays (or the change failed): its own position counts again.
  useEffect(() => {
    if (!switching) heldAtRef.current = null;
  }, [switching]);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(prefs.volume);
  const [muted, setMuted] = useState(prefs.muted);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menu, setMenu] = useState<null | 'subs' | 'audio' | 'tracks' | 'settings'>(null);
  const [subKey, setSubKey] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);
  // An error ends the note: the player shows what went wrong instead.
  useEffect(() => {
    if (error) switchEvent({ type: 'failed' });
  }, [error]);
  /** The file is gone (removed or unmounted): trying again will not help. */
  const [errorGone, setErrorGone] = useState(false);
  const [warningDismissed, setWarningDismissed] = useState(false);
  // The server predicted the file cannot play here; the viewer can still try (browsers under-report).
  const [tryAnyway, setTryAnyway] = useState(false);
  // The browser reported a decoding error while playing.
  const [decodeFailed, setDecodeFailed] = useState(false);
  // Bumped by "Try again" to load the same stream URL into a fresh video element.
  const [reloadKey, setReloadKey] = useState(0);
  // Buffering for a long time without progress: offer a retry instead of an endless spinner.
  const [stalled, setStalled] = useState(false);
  const [ended, setEnded] = useState(false);
  /** Watch credits on the card at the end of a movie: the picture full size until the end. */
  const [movieEndDismissed, setMovieEndDismissed] = useState(false);
  // The picture fades in once the first frame is there (smooth start, also after the next episode begins).
  const [revealed, setRevealed] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  // The viewer closed the "Up next" card for this episode.
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  /** The viewer's report that a recap, intro or credits is wrong (episodes only). */
  const [reportOpen, setReportOpen] = useState(false);
  // Parts skipped automatically in this playback (each only once, so seeking back replays them),
  // and the short "Skipped" notice with a way back.
  const autoSkipped = useRef(new Set<string>());
  const [skipNotice, setSkipNotice] = useState<{ kind: 'recap' | 'intro' | 'credits'; back: number } | null>(null);
  const [audioTracks, setAudioTracks] = useState<BrowserAudioTrack[]>([]);
  const [seekHover, setSeekHover] = useState<{ x: number; w: number; t: number } | null>(null);
  // The stream to load: `base` is the decision's URL. Live (restart) streams are requested with
  // &start=`seek` and really begin at `offset` seconds into the file (the keyframe FFmpeg lands on).
  // `cues` is the start the subtitle files were shifted for: when the real start only became known
  // after the stream began (a slow server), `offset` is corrected and the difference is made up while
  // showing them, without loading the subtitles again.
  const [stream, setStream] = useState<{ base: string; offset: number; seek: number; cues: number } | null>(null);
  const streamRef = useRef(stream);
  streamRef.current = stream;
  const startedRef = useRef(false);
  // Which file's start subtitle is picked (see pickStartSubtitle).
  const subPickedFor = useRef<number | null>(null);
  const [subReadyFor, setSubReadyFor] = useState<number | null>(null);
  const lastSaveRef = useRef(0);
  /** The spot saved last by this player (null: none yet); a player left paused does not save it again. */
  const savedPosRef = useRef<number | null>(null);
  /** When playback paused (null: playing); after a long pause the spot saved elsewhere is looked up. */
  const pausedAtRef = useRef<number | null>(null);
  /** Looking up the spot saved elsewhere: nothing is saved meanwhile. */
  const checkingRef = useRef(false);
  /**
   * Where the viewer was when the stream started changing (another quality, voices or audio track), until
   * the new stream plays. Meanwhile the video element does not know (the new one starts at 0), so a
   * second change or a save in between uses this spot instead of losing the place in the film.
   */
  const heldAtRef = useRef<number | null>(null);
  const saveSpot = (data: LoadedItem, position: number, duration: number, keepalive = false) => {
    if (checkingRef.current) return undefined;
    // A new stream that has not reached its place yet says 0: the place it is going to counts.
    const at = carryPosition(heldAtRef.current, pendingSeekRef.current, position);
    savedPosRef.current = Math.floor(at);
    return saveProgress(data, at, duration, keepalive);
  };
  const lastTickRef = useRef(-1);
  const pendingSeekRef = useRef<number | null>(null);
  const resumeAtRef = useRef<number | null>(null);
  const playAfterLoadRef = useRef(true);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const subKeyRef = useRef<string | null>(null);
  const [activeTrack, setActiveTrack] = useState<{ video: HTMLVideoElement; track: TextTrack; stream: string | null; load: number } | null>(null);
  /** Subtitle files (by address) that loaded or failed: the chosen one shows "Loading subtitle…" until it is in. */
  const trackLoads = useRef(new Map<string, 'loaded' | 'error'>());
  const [subStatus, setSubStatus] = useState<'loading' | 'error' | null>(null);
  const [subLoadingShown, setSubLoadingShown] = useState(false);
  const [subDelay, setSubDelay] = useState(0);
  // A live stream restarted at a new position: the last picture of the old one stays on screen
  // (drawn on a canvas, on black so the bars of a wide film stay black) until the new one shows its
  // first frame, instead of the artwork behind it.
  const freezeRef = useRef<HTMLCanvasElement>(null);
  const [frozen, setFrozen] = useState(false);
  const freezeFrame = useCallback(() => {
    const v = videoRef.current;
    const canvas = freezeRef.current;
    if (!v || !canvas || v.readyState < 2 || !v.videoWidth) return;
    try {
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      canvas.getContext('2d')?.drawImage(v, 0, 0);
      setFrozen(true);
    } catch {
      // Nothing to show: the artwork stays, as before.
    }
  }, []);

  const info = playback.data;
  const qualityNames = { auto: t('player.quality.auto'), original: t('player.quality.original') };
  /** Loads a live stream; a start that was only guessed is corrected once the server knows it. */
  const beginStream = useCallback((base: string, r: StreamStart) => {
    const begun = { base, offset: r.offset, seek: r.seek, cues: r.offset };
    setStream(begun);
    r.late
      ?.then((real) => setStream((cur) => (cur === begun && Number.isFinite(real) ? { ...begun, offset: real } : cur)))
      .catch(() => undefined);
  }, []);
  // Files the browser cannot open as they are come in short pieces (HLS) where the browser plays
  // those: seeking, skipping and resuming load another piece, never a new stream. Otherwise the
  // live stream, restarted at the new position.
  // When the pieces cannot be played (the server could not make them), the live stream takes over.
  const [hlsBrokenFor, setHlsBrokenFor] = useState<number | null>(null);
  const hlsBroken = !!info && hlsBrokenFor === info.file.id;
  const fileId = info?.file.id;
  const hlsUrl = info?.decision.hlsUrl && HLS_SUPPORT && !hlsBroken ? info.decision.hlsUrl : null;
  const streamBase = hlsUrl ?? info?.decision.streamUrl ?? null;
  const live = !hlsUrl && info?.decision.seek === 'restart';
  // Only use a stream that belongs to the current decision (avoids loading a stale URL after an audio switch).
  const current = stream && info && stream.base === streamBase ? stream : null;
  const offset = live && current ? current.offset : 0;
  // The browser gets the original Dolby track (it said it plays that), and it has not failed yet.
  const playsDolby = Boolean(info?.analysis && info.analysis.audio.action !== 'convert' && isDolby(info.analysis.audio.codec)) && !convertDolby;
  const playsDolbyRef = useRef(playsDolby);
  playsDolbyRef.current = playsDolby;
  // What the subtitle files were shifted for, and what is still to be made up when showing them.
  const cueOffset = live && current ? current.cues : 0;
  const cueShift = cueOffset - offset;
  const subs = useMemo(() => info?.subtitles ?? [], [info]);
  const next = item.data?.next ?? null;
  // Where to start: ?t= when the viewer already chose (Resume / From start buttons), otherwise the
  // saved position — and then the viewer is asked first (resume or start over).
  const [startChoice, setStartChoice] = useState<number | null>(null);
  const suggestedStart = useMemo(() => startPosition(params.get('t'), item.data?.progress), [params, item.data?.progress]);
  const askResume = params.get('t') === null && suggestedStart > 0 && startChoice === null && !startedRef.current;
  const start = startChoice ?? suggestedStart;
  // The video here gives the length of a direct-play file, but it never loads while casting (0:00 / 0:00): then the server's.
  const totalDuration = live ? (info?.decision.durationSec ?? file?.durationSec ?? 0) : duration || (info?.decision.durationSec ?? file?.durationSec ?? 0);
  const streamSrc = current ? (live && current.seek > 0 ? withParam(current.base, 'start', current.seek.toFixed(3)) : current.base) : null;
  // A change that the server answers with the same stream (nothing new to load): the note goes and it
  // plays on, instead of waiting for a stream that never comes.
  const switchFrom = useRef<{ src: string | null; at: number } | null>(null);
  useEffect(() => {
    if (!switching) {
      switchFrom.current = null;
      return;
    }
    if (switchFrom.current === null) {
      switchFrom.current = { src: streamSrc, at: playback.dataUpdatedAt };
      return;
    }
    // A new answer came (another time than at the start) with the same stream as before.
    const from = switchFrom.current;
    if (!playback.isFetching && playback.dataUpdatedAt !== from.at && streamSrc === from.src && !switching.loading) {
      switchEvent({ type: 'done' });
      const v = videoRef.current;
      if (v && playAfterLoadRef.current && v.paused) void v.play().catch(() => setPlaying(false));
    }
  }, [switching, streamSrc, playback.isFetching, playback.dataUpdatedAt]);

  // HLS through hls.js: the pieces are loaded into the video element (Safari plays the list itself).
  // It starts loading at the resume position, keeps a minute ahead, and recovers from a lost
  // connection or a decoding hiccup by itself before giving up.
  useEffect(() => {
    if (!hlsUrl || HLS_SUPPORT !== 'mse' || !streamSrc) return;
    const v = videoRef.current;
    if (!v) return;
    let destroyed = false;
    let hls: { destroy(): void } | null = null;
    // Carry on with the live stream, from where the viewer is.
    const fallBack = () => {
      if (destroyed) return;
      const at = v.currentTime > 0 ? v.currentTime : pendingSeekRef.current;
      resumeAtRef.current = at && at > 0 ? at : null;
      // With the original Dolby track: that is what this browser stumbles over most likely.
      if (playsDolbyRef.current) setDolbyFailedFor(fileId ?? null);
      else setHlsBrokenFor(fileId ?? null);
    };
    void loadHls().then(({ default: Hls }) => {
      if (destroyed) return;
      const h = new Hls({ startPosition: pendingSeekRef.current ?? -1, maxBufferLength: 60, maxMaxBufferLength: 120, backBufferLength: 60, xhrSetup: (xhr, url) => {
        xhr.withCredentials = new URL(url, window.location.href).origin === window.location.origin;
      } });
      hls = h;
      let networkRetries = 0;
      let mediaRetries = 0;
      h.on(Hls.Events.FRAG_LOADED, () => (networkRetries = 0));
      h.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries++ < 4) setTimeout(() => !destroyed && h.startLoad(), 1000 * networkRetries);
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries++ < 2) h.recoverMediaError();
        else fallBack();
      });
      h.loadSource(streamSrc);
      h.attachMedia(v);
    }).catch(() => {
      // The player code itself did not load (offline, or the server was just updated).
      if (!destroyed) fallBack();
    });
    return () => {
      destroyed = true;
      hls?.destroy();
    };
  }, [hlsUrl, streamSrc, reloadKey, fileId]);

  /** Current position in the file (not in the current stream). */
  const currentTime = useCallback(() => offset + (videoRef.current?.currentTime ?? 0), [offset]);
  /**
   * The spot to carry to a new stream: the one held by a change still under way, else where the
   * next stream is to start, else where the video is. Held until the new stream plays.
   */
  const holdPosition = useCallback(() => {
    const at = carryPosition(heldAtRef.current, resumeAtRef.current ?? pendingSeekRef.current, currentTime());
    heldAtRef.current = at;
    return at;
  }, [currentTime]);

  // ---------------------------------------------------------------- casting (Chromecast)
  const cast = useCast(
    file && item.data
      ? { fileId: file.id, item: { kind: item.data.kind, id: item.data.id }, audioIndex: info?.file.id === file.id ? info.decision.audioIndex : null, optimizationId: info?.file.id === file.id ? info.decision.optimized?.id : undefined, title: item.data.title, subtitle: item.data.subtitle, posterPath: item.data.poster ?? item.data.backdrop, subtitleKey: subKey, subtitleStyle: { subtitleSize: prefs.subtitleSize, subtitleColor: prefs.subtitleColor, subtitleBackground: prefs.subtitleBackground, subtitleEdge: prefs.subtitleEdge, castSubtitleDefaults: prefs.castSubtitleDefaults }, locate: (target) => locateStart(file.id, target, info?.file.id === file.id ? info.decision.optimized?.id : undefined) }
      : null,
  );
  const castingRef = useRef(false);
  // Stable for the callbacks below (the hook's object changes with every position update).
  const castRef = useRef(cast);
  castRef.current = cast;

  // ---------------------------------------------------------------- stream (re)initialisation
  // Decide where the stream starts whenever a new playback decision arrives (first load or audio switch).
  useEffect(() => {
    if (!info || askResume) return;
    const target = resumeAtRef.current ?? (startedRef.current ? 0 : start);
    resumeAtRef.current = null;
    pendingSeekRef.current = target > 0 ? target : null;
    const base = streamBase!;
    if (stream && stream.base === base) {
      // Same stream as before (e.g. a setting changed that does not affect this file): nothing to reload.
      pendingSeekRef.current = null;
      setBuffering(false);
      return;
    }
    if (!live || target <= 0) {
      setStream({ base, offset: 0, seek: 0, cues: 0 });
      return;
    }
    let cancelled = false;
    setStream(null);
    locateStart(info.file.id, target, info.decision.optimized?.id).then((r) => !cancelled && beginStream(base, r));
    return () => {
      cancelled = true;
    };
    // `stream` is read only to detect "unchanged"; re-running on its changes would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, start, askResume, hlsBroken]);

  /** Requests a new live stream starting at the keyframe before `target` (debounced while scrubbing). */
  const restartAt = useCallback(
    (target: number) => {
      if (!info) return;
      clearTimeout(restartTimer.current);
      setTime(target);
      restartTimer.current = setTimeout(async () => {
        const v = videoRef.current;
        playAfterLoadRef.current = v ? !v.paused || !startedRef.current : true;
        setBuffering(true);
        if (startedRef.current) switchEvent({ type: 'start', reason: 'seek' });
        // What plays now is about to be replaced (a skip or seek): it must not carry on under the spinner.
        v?.pause();
        const r = await locateStart(info.file.id, target, info.decision.optimized?.id);
        const cur = streamRef.current;
        // The same stream as now (a seek near where it started): the address does not change, so
        // nothing would load and the spinner would stay. Seek in what is there instead.
        if (v && cur && cur.base === streamBase && cur.seek === r.seek) {
          v.currentTime = Math.max(0, target - cur.offset);
          setBuffering(false);
          if (playAfterLoadRef.current && v.paused) void v.play().catch(() => setPlaying(false));
          return;
        }
        pendingSeekRef.current = target;
        freezeFrame();
        beginStream(streamBase!, r);
      }, 250);
    },
    [info, streamBase, freezeFrame, beginStream],
  );
  useEffect(() => () => clearTimeout(restartTimer.current), []);

  const seekTo = useCallback(
    (target: number) => {
      if (castingRef.current) return castRef.current.seek(target);
      const v = videoRef.current;
      if (!v) return;
      const max = Math.max(0, (totalDuration || v.duration || 0) - 0.5);
      const t = Math.max(0, Math.min(max, target));
      // Live (converted) streams are not seekable for the browser (seekable = [0, 0]): setting
      // currentTime makes it silently reload the stream from its start. Every seek therefore asks the
      // server for a new stream that begins at the keyframe before `t`.
      if (live) restartAt(t);
      else v.currentTime = t;
    },
    [live, totalDuration, restartAt],
  );

  // While casting: the page shows the TV's position and state, pauses its own picture, and saves
  // progress; when casting ends, the page stays paused at the TV's position.
  useEffect(() => {
    const was = castingRef.current;
    castingRef.current = cast.active;
    const v = videoRef.current;
    if (cast.active && !was) v?.pause();
    if (!cast.active && was) seekTo(cast.time);
    onCasting?.(cast.active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast.active]);
  // Minimized while casting, the player is the cast bar along the bottom: the page makes room for it.
  const castBar = mini && cast.active;
  useEffect(() => {
    document.documentElement.classList.toggle('has-cast-bar', castBar);
    return () => document.documentElement.classList.remove('has-cast-bar');
  }, [castBar]);
  // The TV's position belongs to the file it plays: after the next episode starts here, it is the old
  // episode's until the TV has the new one (otherwise it would count as near the end of this one too).
  const castHere = cast.active && file !== undefined && file !== null && cast.fileId === file.id;
  useEffect(() => {
    if (!castHere) return;
    setTime(cast.time);
    setPlaying(cast.playing);
  }, [castHere, cast.time, cast.playing]);
  const castSaved = useRef(0);
  useEffect(() => {
    // Not before the TV got to the resume point (one that begins at 0 first would overwrite it).
    if (!castHere || !cast.settled || !item.data || Date.now() - castSaved.current < SAVE_INTERVAL_MS) return;
    castSaved.current = Date.now();
    void saveSpot(item.data, cast.time, totalDuration);
  }, [castHere, cast.settled, cast.time, item.data, totalDuration]);
  // Another file while casting (the next episode): it goes to the TV, from where it should start.
  const castLoading = useRef<number | null>(null);
  useEffect(() => {
    if (!cast.active || !file || !item.data || cast.fileId === file.id || askResume || castLoading.current === file.id) return;
    // With the subtitle this title starts with (picked below once its list is known).
    if (subReadyFor !== file.id) return;
    // The TV started a title itself (the next episode, with its remote): the page follows it instead.
    if (cast.tvItem && cast.tvItem.fileId === cast.fileId) return;
    castLoading.current = file.id;
    void cast.reload(start).catch((err) => toast.error(t('player.castFailed', { reason: err instanceof Error ? err.message : String(err) }))).finally(() => {
      castLoading.current = null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast.active, cast.fileId, cast.tvItem, file?.id, item.data, askResume, start, subReadyFor]);
  useEffect(() => {
    if (cast.active && cast.tvItem && (cast.tvItem.kind !== kind || cast.tvItem.id !== id)) onPlayItem(cast.tvItem.kind, cast.tvItem.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast.active, cast.tvItem]);
  useEffect(() => {
    if (cast.error) toast.error(t('player.castFailed', { reason: cast.error }));
  }, [cast.error]);

  // ---------------------------------------------------------------- controls visibility
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const poke = useCallback(() => {
    setControlsVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!videoRef.current?.paused) {
        setControlsVisible(false);
        setMenu(null);
      }
    }, HIDE_CONTROLS_MS);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  // ---------------------------------------------------------------- actions
  const togglePlay = useCallback(() => {
    if (castingRef.current) return castRef.current.togglePlay();
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  }, []);

  // Quick presses add up ("+30"); a converted stream restarts once, after the last press.
  const pendingSeek = useRef<PendingSeek | null>(null);
  const seekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [seekFlash, setSeekFlash] = useState<{ total: number; at: number } | null>(null);
  const seekBy = useCallback(
    (delta: number) => {
      const p = addSeek(pendingSeek.current, Date.now(), currentTime(), delta, totalDuration || videoRef.current?.duration || 0);
      pendingSeek.current = p;
      setSeekFlash({ total: p.total, at: p.at });
      clearTimeout(seekTimer.current);
      if (live) seekTimer.current = setTimeout(() => seekTo(p.target), 450);
      else seekTo(p.target);
    },
    [seekTo, currentTime, totalDuration, live],
  );
  useEffect(() => () => clearTimeout(seekTimer.current), []);
  useEffect(() => {
    if (!seekFlash) return;
    const t = setTimeout(() => setSeekFlash(null), SEEK_COMBINE_MS);
    return () => clearTimeout(t);
  }, [seekFlash]);
  const seekStep = prefs.seekStep;

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void wrapRef.current?.requestFullscreen?.().catch(() => undefined);
  }, []);

  const applyVolume = useCallback((v: number, m: boolean) => {
    if (cast.active) {
      cast.setVolume(v);
      if (m !== cast.muted) cast.toggleMute();
    } else {
      const el = videoRef.current;
      if (el) {
        el.volume = v;
        el.muted = m;
      }
    }
    setVolume(v);
    setMuted(m);
    setPrefs({ volume: v, muted: m });
  }, [cast.active, cast.muted, cast.setVolume, cast.toggleMute]);

  const selectSubtitle = useCallback(
    (key: string | null) => {
      setSubKey(key);
      subKeyRef.current = key;
      const v = videoRef.current;
      if (!v) return;
      const element = Array.from(v.querySelectorAll('track')).find((track) => track.dataset.subtitleKey === key);
      const selected = element?.track ?? null;
      const loaded = element ? trackLoads.current.get(element.getAttribute('src') ?? '') : undefined;
      setSubStatus(!element || loaded === 'loaded' || element.readyState === 2 ? null : loaded === 'error' || element.readyState === 3 ? 'error' : 'loading');
      for (let i = 0; i < v.textTracks.length; i++) {
        const track = v.textTracks[i]!;
        // "hidden" loads the cues without the browser drawing them; SubtitleOverlay renders them.
        track.mode = track === selected ? 'hidden' : 'disabled';
      }
      if (selected) selected.mode = 'hidden';
      setActiveTrack(selected && !v.seeking ? { video: v, track: selected, stream: streamSrc, load: reloadKey } : null);
    },
    [streamSrc, reloadKey],
  );

  /** A subtitle picked by the viewer: apply it and remember the choice for the next episode or movie. */
  const chooseSubtitle = useCallback(
    (key: string | null) => {
      selectSubtitle(key);
      if (cast.active) cast.setSubtitle(key);
      const opt = key ? subs.find((o) => o.key === key) : undefined;
      setPrefs(
        opt
          ? { subtitleLanguage: normalizeLanguage(opt.language), subtitleForced: opt.forced, subtitleLabel: opt.language ? '' : opt.label }
          : { subtitleLanguage: '', subtitleForced: false, subtitleLabel: '' },
      );
    },
    [cast.active, cast.setSubtitle, selectSubtitle, subs],
  );
  // "Loading subtitle…" only once it takes a moment (a cached file is in at once, without a flash).
  useEffect(() => {
    if (subStatus !== 'loading') {
      setSubLoadingShown(false);
      return;
    }
    const timer = setTimeout(() => setSubLoadingShown(true), 600);
    return () => clearTimeout(timer);
  }, [subStatus]);
  // What the TV reported last for this file: its first report is what it was given (or its default),
  // not a choice made there, so only a change after that counts as one.
  const tvSeen = useRef<{ file: number; audio?: number | null; subtitle?: string | null } | null>(null);
  const tvChanged = (field: 'audio' | 'subtitle', value: number | string | null): boolean => {
    if (!file) return false;
    const seen = tvSeen.current?.file === file.id ? tvSeen.current : { file: file.id };
    tvSeen.current = { ...seen, [field]: value };
    return field in seen && seen[field] !== value;
  };
  // An audio track chosen on the TV (its remote): remembered, as if chosen here.
  useEffect(() => {
    if (!castHere || cast.tvAudioIndex === undefined || cast.tvAudioIndex === null) return;
    if (!tvChanged('audio', cast.tvAudioIndex)) return;
    const language = file?.audioTracks.find((t) => t.index === cast.tvAudioIndex)?.language;
    if (language) setPrefs({ audioLanguage: language });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castHere, cast.tvAudioIndex]);

  // A subtitle chosen on the TV (its remote): shown here too and remembered, as if chosen here. "Off"
  // from the TV is not taken: Google's framework reports it when it loses the track (loading, a
  // seek), and taking it would forget the subtitle; turning it off is done here.
  useEffect(() => {
    if (!castHere || cast.tvSubtitleKey === undefined) return;
    if (!tvChanged('subtitle', cast.tvSubtitleKey) || cast.tvSubtitleKey === subKeyRef.current) return;
    if (cast.tvSubtitleKey === null || !subs.some((o) => o.key === cast.tvSubtitleKey)) return;
    chooseSubtitle(cast.tvSubtitleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castHere, cast.tvSubtitleKey]);

  // A subtitle fetched online joins the file's subtitles and is selected once its track exists.
  const pendingSubtitle = useRef<string | null>(null);
  const addSubtitle = useCallback(
    (option: SubtitleOption) => {
      qc.setQueryData<PlaybackInfo>(playbackKey, (old) => (old && !old.subtitles.some((s) => s.key === option.key) ? { ...old, subtitles: [...old.subtitles, { ...option, url: onPlaybackEndpoint(old, option.url) }] } : old));
      pendingSubtitle.current = option.key;
      if (subs.some((s) => s.key === option.key)) {
        pendingSubtitle.current = null;
        chooseSubtitle(option.key);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, subs, chooseSubtitle, ...playbackKey],
  );
  useEffect(() => {
    const key = pendingSubtitle.current;
    if (key && subs.some((s) => s.key === key)) {
      pendingSubtitle.current = null;
      chooseSubtitle(key);
    }
  }, [subs, chooseSubtitle]);
  // A subtitle Bazarr made or synced: added, or put in place of the old one (a new address, so it loads
  // again), and selected.
  const applyImproved = useCallback(
    (option: SubtitleOption) => {
      qc.setQueryData<PlaybackInfo>(playbackKey, (old) => {
        if (!old) return old;
        const next = { ...option, url: onPlaybackEndpoint(old, option.url) };
        return { ...old, subtitles: old.subtitles.some((s) => s.key === option.key) ? old.subtitles.map((s) => (s.key === option.key ? next : s)) : [...old.subtitles, next] };
      });
      pendingSubtitle.current = option.key;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, ...playbackKey],
  );
  const removeSubtitle = useMutation({
    mutationFn: (option: SubtitleOption) => api.del(`/api/online-subtitles/${option.url.match(/(\d+)\.vtt(?:\?|$)/)?.[1]}`),
    onSuccess: (_r, option) => {
      if (subKeyRef.current === option.key) chooseSubtitle(null);
      qc.setQueryData<PlaybackInfo>(playbackKey, (old) => (old ? { ...old, subtitles: old.subtitles.filter((s) => s.key !== option.key) } : old));
      void qc.invalidateQueries({ queryKey: ['online-subtitles', file?.id] });
      toast.success(t('onlineSubs.removed'));
    },
    onError: (err) => toast.error(err),
  });

  // Every subtitle keeps its sync correction (one fetched online, and one next to or inside the file): chosen, it
  // starts at the saved one; changed, the new one is saved a moment after the last step, for everyone who watches
  // this file with it, on every device. A correction belongs to one subtitle file.
  const delayFor = useRef<string | null>(null);
  useEffect(() => {
    if (!subKey || subKey === delayFor.current) return;
    delayFor.current = subKey;
    const opt = subs.find((o) => o.key === subKey);
    setSubDelay(opt?.delay ?? 0);
  }, [subKey, subs]);
  const pendingDelay = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void; url: string } | null>(null);
  const changeDelay = useCallback(
    (next: number) => {
      setSubDelay(next);
      const opt = subs.find((o) => o.key === subKeyRef.current);
      const url = opt ? subtitleDelayUrl(opt) : null;
      if (!opt || !url) return;
      if (pendingDelay.current) {
        clearTimeout(pendingDelay.current.timer);
        // A step for another subtitle is saved now, not lost.
        if (pendingDelay.current.url !== url) pendingDelay.current.save();
      }
      const save = () => {
        pendingDelay.current = null;
        api
          .put(url, { delay: next })
          .then(() => qc.setQueriesData<PlaybackInfo>({ queryKey: ['playback', file?.id] }, (old) => (old ? { ...old, subtitles: old.subtitles.map((s) => (s.key === opt.key ? { ...s, delay: next } : s)) } : old)))
          .catch((err) => toast.error(err));
      };
      pendingDelay.current = { timer: setTimeout(save, 800), save, url };
    },
    [subs, qc, file?.id],
  );
  // Closing the player right after a step still saves it.
  useEffect(
    () => () => {
      const pending = pendingDelay.current;
      if (!pending) return;
      clearTimeout(pending.timer);
      pending.save();
    },
    [],
  );

  /** Changes an audio setting and reloads the stream at the current position when needed. */
  const changeAudioPrefs = useCallback(
    (patch: Partial<Pick<PlaybackPrefs, 'audioOutput' | 'boostVoices' | 'levelVolume' | 'quality'>>) => {
      // The same choice again: nothing changes, so nothing to load.
      const now = getPrefs();
      if ((Object.keys(patch) as (keyof typeof patch)[]).every((k) => now[k] === patch[k])) return;
      const v = videoRef.current;
      if (startedRef.current) {
        const changing = heldAtRef.current !== null;
        resumeAtRef.current = cast.active ? currentTime() : holdPosition();
        // A second change before the first one played: keep playing afterwards as the viewer was.
        if (!changing) playAfterLoadRef.current = v ? !v.paused : true;
        // The sound changes with a new stream: stop here and say so until it plays again, instead of
        // playing on with the old sound until the new stream is there.
        if (!cast.active) {
          switchEvent({ type: 'start', reason: patch.quality !== undefined ? 'quality' : patch.audioOutput !== undefined ? 'load' : 'voices' });
          setBuffering(true);
          v?.pause();
        }
      }
      // Another quality may mean another stored copy (or none): the server chooses again.
      if (patch.quality !== undefined && file) optimizationIds.current.delete(file.id);
      setPrefs(patch);
    },
    [currentTime, holdPosition, cast.active, file],
  );

  /** Native switching (Safari) when direct playing; otherwise ask the server for a stream with that track. */
  const selectNativeAudio = useCallback((trackId: string) => {
    const list = (videoRef.current as unknown as { audioTracks?: AudioTrackList } | null)?.audioTracks;
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i]!.enabled = list[i]!.id === trackId;
    const picked = Array.from({ length: list.length }, (_, i) => list[i]!).find((t) => t.id === trackId);
    if (picked?.language) setPrefs({ audioLanguage: picked.language });
    setAudioTracks(Array.from({ length: list.length }, (_, i) => ({ id: list[i]!.id, label: list[i]!.label, language: list[i]!.language, enabled: list[i]!.enabled })));
  }, []);

  const selectServerAudio = useCallback(
    (index: number) => {
      if (index === info?.decision.audioIndex) return;
      // Remembered for the next episode or film (its track in this language, when it has one).
      const language = file?.audioTracks.find((t) => t.index === index)?.language;
      if (language) setPrefs({ audioLanguage: language });
      if (cast.active) {
        setAudioChoice(index);
        setMenu(null);
        void cast.setAudio(currentTime(), index);
        return;
      }
      const v = videoRef.current;
      const changing = heldAtRef.current !== null;
      resumeAtRef.current = holdPosition();
      if (!changing) playAfterLoadRef.current = v ? !v.paused : true;
      setBuffering(true);
      switchEvent({ type: 'start', reason: 'audio' });
      v?.pause();
      setAudioChoice(index);
    },
    [cast.active, cast.setAudio, info, currentTime, holdPosition, file],
  );

  const goNext = useCallback(() => {
    if (!next) return;
    setCountdown(null);
    onPlayItem('episode', next.id);
  }, [onPlayItem, next]);

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    onClose(item.data?.backHref);
  }, [onClose, item.data]);

  const minimize = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setMenu(null);
    onMinimize(item.data?.backHref);
  }, [onMinimize, item.data]);

  // ---------------------------------------------------------------- reset when the item changes (auto-next)
  useEffect(() => {
    startedRef.current = false;
    pendingSeekRef.current = null;
    resumeAtRef.current = null;
    playAfterLoadRef.current = true;
    setAudioChoice(null);
    setStream(null);
    setSubDelay(0);
    delayFor.current = null;
    setActiveTrack(null);
    setFrozen(false);
    setEnded(false);
    setRevealed(false);
    setCountdown(null);
    setUpNextDismissed(false);
    setMovieEndDismissed(false);
    setStartChoice(null);
    setShowHelp(false);
    autoSkipped.current.clear();
    setSkipNotice(null);
    setError(null);
    setErrorGone(false);
    setStalled(false);
    setWarningDismissed(false);
    setTryAnyway(false);
    setDecodeFailed(false);
    setTime(0);
    setDuration(0);
    setBuffering(true);
  }, [kind, id]);

  // The subtitle a title starts with (the account's choice or the last one), once per file: when the
  // video loads, or straight away while casting (the TV plays, so the video here may never load and the
  // cast would start without it).
  const pickStartSubtitle = () => {
    if (!file || info?.file.id !== file.id || subPickedFor.current === file.id) return;
    subPickedFor.current = file.id;
    const p = getPrefs();
    const playingAudio = file.audioTracks.find((t) => t.index === info.decision.audioIndex)?.language ?? null;
    selectSubtitle(initialSubtitle(subs, langPrefs.current, { language: p.subtitleLanguage, forced: p.subtitleForced, label: p.subtitleLabel }, playingAudio));
    setSubReadyFor(file.id);
  };
  useEffect(() => {
    if (cast.active) pickStartSubtitle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast.active, file?.id, info]);

  // ---------------------------------------------------------------- video element events
  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!live) setDuration(v.duration);
    v.volume = volume;
    v.muted = muted;
    v.playbackRate = speed;
    const pending = pendingSeekRef.current;
    pendingSeekRef.current = null;
    // Direct play: jump to the resume/seek position. Live streams already begin at the keyframe
    // just before it; seeking inside them would make the browser reload the stream from its start.
    if (pending !== null && !live) {
      const local = pending - offset;
      if (local > 0.05 && local < v.duration - 1) v.currentTime = local;
    }
    if (!startedRef.current) {
      startedRef.current = true;
      pickStartSubtitle();
      // Preferred audio language in browsers that switch tracks natively (direct play only).
      const list = (v as unknown as { audioTracks?: AudioTrackList }).audioTracks;
      if (!live && list && list.length > 0) {
        const pref = getPrefs().audioLanguage || langPrefs.current.audioLanguage;
        const tracks = Array.from({ length: list.length }, (_, i) => list[i]!);
        const match = pref ? tracks.find((t) => sameLanguage(t.language, pref)) : undefined;
        if (match) for (const t of tracks) t.enabled = t === match;
        setAudioTracks(tracks.map((t) => ({ id: t.id, label: t.label, language: t.language, enabled: t.enabled })));
      }
    } else {
      // A new stream (seek or audio switch) re-created the text tracks: restore the chosen subtitle.
      selectSubtitle(subKeyRef.current);
    }
    // While casting, the TV plays: the page only keeps the picture ready.
    if (playAfterLoadRef.current && !castingRef.current) {
      void v.play().catch(() => {
        // Autoplay with sound can be blocked; the user just presses play.
        setPlaying(false);
        setBuffering(false);
      });
    } else setBuffering(false);
    playAfterLoadRef.current = true;
  };

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    // The picture is moving, so nothing is loading. Some browsers (notably with live remux
    // streams) fire "waiting" but never a matching "playing", which left the spinner up.
    if (!v.paused && v.currentTime !== lastTickRef.current) setBuffering(false);
    lastTickRef.current = v.currentTime;
    if (!item.data) return;
    const t = offset + v.currentTime;
    setTime(t);
    if (v.buffered.length) setBuffered(offset + v.buffered.end(v.buffered.length - 1));
    const now = Date.now();
    if (!v.paused && now - lastSaveRef.current > SAVE_INTERVAL_MS) {
      lastSaveRef.current = now;
      void saveSpot(item.data, t, totalDuration || v.duration);
    }
  };

  const onPause = () => {
    setPlaying(false);
    setControlsVisible(true);
    const v = videoRef.current;
    if (v && item.data && startedRef.current && !v.ended) {
      pausedAtRef.current = Date.now();
      if (savesOnLeave(currentTime(), savedPosRef.current)) void saveSpot(item.data, currentTime(), totalDuration || v.duration);
    }
  };

  // Playing again after a long pause: where was this title watched meanwhile, on another device?
  const checkElsewhere = () => {
    const since = pausedAtRef.current;
    pausedAtRef.current = null;
    if (!item.data || castingRef.current || since === null || Date.now() - since < LONG_PAUSE_MS) return;
    const key = item.data.kind === 'movie' ? 'movieId' : 'episodeId';
    const id = item.data.id;
    checkingRef.current = true;
    void api
      .get<Array<{ movieId: number | null; episodeId: number | null; positionSec: number; completed: boolean }>>('/api/progress')
      .then((rows) => {
        const target = watchedElsewhere(savedPosRef.current, rows.find((r) => r[key] === id));
        checkingRef.current = false;
        if (target === null) return;
        savedPosRef.current = target;
        seekTo(target);
      })
      .catch(() => {
        checkingRef.current = false;
      });
  };

  const onEnded = () => {
    setEnded(true);
    setPlaying(false);
    setControlsVisible(true);
    const v = videoRef.current;
    const total = totalDuration || v?.duration || 0;
    if (v && item.data) void saveSpot(item.data, total, total)?.then(() => qc.invalidateQueries({ queryKey: ['home'] }));
    if (next && getPrefs().autoplayNext && !upNextDismissed) setCountdown((c) => c ?? getPrefs().autoplayCountdown);
    // A movie played to the end: back to its page.
    if (item.data?.kind === 'movie' && !mini) exit();
  };

  const onError = async () => {
    const v = videoRef.current;
    const code = v?.error?.code;
    const reasons = info?.decision.reasons ?? [];
    setBuffering(false);
    if (code === 4 || code === 3) {
      // Browsers also report a failed HTTP request (connection lost, file removed, drive unmounted)
      // as "format not supported". Rule those out before blaming the format.
      const reachable = streamSrc ? await fetch(streamSrc, { method: 'HEAD', credentials: 'same-origin' }).then(() => true, () => false) : true;
      const gone = reachable
        ? await api.get(`/api/media/${file?.id}/available`).then(
            () => null,
            (err: unknown) => (err instanceof ApiError && err.status === 404 ? errorMessage(err) : null),
          )
        : null;
      // A stream that already played was understood by the browser: a later "not supported" is a transfer problem.
      if (!reachable || (code === 4 && startedRef.current && !gone)) setError(t('player.errors.interrupted'));
      else if (gone) {
        setError(gone);
        setErrorGone(true);
      } else if (playsDolby && file) {
        // The browser promised Dolby but does not play this: once more with the audio converted.
        const at = v && v.currentTime > 0 ? v.currentTime + offset : pendingSeekRef.current;
        resumeAtRef.current = at && at > 0 ? at : null;
        setBuffering(true);
        switchEvent({ type: 'start', reason: 'sound' });
        setDolbyFailedFor(file.id);
      } else if (info?.analysis) setDecodeFailed(true);
      else setError(reasons.length ? t('player.errors.cannotPlay', { reasons: reasons.join('; ') }) : t('player.errors.cannotDecode'));
    } else if (code === 2) {
      setError(t('player.errors.interrupted'));
    } else {
      setError(t('player.errors.failed'));
    }
  };

  /** Loads the stream again from where playback stopped (after a network error or a stall). */
  const retry = useCallback(() => {
    const at = time;
    setError(null);
    setErrorGone(false);
    setStalled(false);
    setBuffering(true);
    playAfterLoadRef.current = true;
    if (live) restartAt(at);
    else {
      pendingSeekRef.current = at > 0 ? at : null;
      setReloadKey((k) => k + 1);
    }
  }, [time, live, restartAt]);

  // The spinner follows the video itself: while it is shown, the element is checked twice a second
  // and the spinner goes as soon as the picture really moves (or stands ready while paused). Events
  // alone were not enough: around a change of stream (the next episode starting) a "waiting" could
  // come after the last "playing", and nothing cleared it again.
  useEffect(() => {
    if (!buffering || !streamSrc) return;
    let last = videoRef.current?.currentTime ?? -1;
    const check = setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < HAVE_FUTURE_DATA) return;
      if (v.paused || v.currentTime !== last) setBuffering(false);
      last = v.currentTime;
    }, 500);
    return () => clearInterval(check);
  }, [buffering, streamSrc]);

  // The picture moves: whatever the browser's events said (some browsers keep reporting "waiting"
  // on a live stream with a thin buffer while it plays on), nothing is loading. Checked from the
  // video itself, a few times a second, so the spinner never covers a video that plays.
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    setMoving(false);
    if (!streamSrc) return;
    const video = videoRef.current;
    if (!video) return;
    if (typeof video.requestVideoFrameCallback === 'function') {
      let alive = true;
      let frameId = 0;
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const onFrame = () => {
        if (!alive) return;
        setMoving(true);
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => alive && setMoving(false), MOVING_WITHIN_MS);
        frameId = video.requestVideoFrameCallback(onFrame);
      };
      frameId = video.requestVideoFrameCallback(onFrame);
      return () => {
        alive = false;
        clearTimeout(idleTimer);
        if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(frameId);
      };
    }
    let last = -1;
    let movedAt = 0;
    const check = setInterval(() => {
      const v = videoRef.current;
      if (!v) return;
      const now = Date.now();
      if (!v.paused && last >= 0 && v.currentTime !== last) movedAt = now;
      last = v.currentTime;
      setMoving(now - movedAt < MOVING_WITHIN_MS);
    }, 400);
    return () => clearInterval(check);
  }, [streamSrc, reloadKey]);
  // A change to a new stream keeps the spinner until the new one plays, whatever the old one reports.
  const loading = ((buffering || !streamSrc) && !moving) || switching !== null;

  useEffect(() => {
    if (!loading || error || ended) {
      setStalled(false);
      return;
    }
    const t = setTimeout(() => setStalled(true), STALL_HINT_MS);
    return () => clearTimeout(t);
  }, [loading, error, ended, streamSrc]);

  // ---------------------------------------------------------------- "Up next" near the end
  // Shown in the last seconds of an episode (long enough for the autoplay countdown), not earlier.
  // With detected credits (and nothing after them) it already appears when the credits begin.
  const upNextAt = next ? upNextStart(item.data?.segments, file?.id, totalDuration, prefs.autoplayCountdown) : null;
  const nearEnd = upNextAt !== null && time >= upNextAt;
  const showUpNext = Boolean(next) && !mini && !error && (ended || (nearEnd && !upNextDismissed));
  // The end of a movie: the picture moves aside for "Watch this too" while the credits play; at the
  // very end the player closes (a scene after the credits plays full size first).
  const isMovie = item.data?.kind === 'movie';
  const movieEnd = isMovie ? movieEndWindow(item.data?.segments, file?.id, totalDuration) : null;
  const showMovieEnd = Boolean(movieEnd) && !mini && !error && !cast.active && !movieEndDismissed && !ended && time >= movieEnd!.from && time < movieEnd!.until;
  const suggestion = useQuery({
    queryKey: ['movie-suggestion', id],
    queryFn: () => api.get<{ suggestion?: MovieSuggestion | null }>(`/api/movies/${id}/suggestion`).then((r) => r.suggestion ?? null),
    // Asked a minute before the card shows, so it is there in time.
    enabled: Boolean(movieEnd) && time >= movieEnd!.from - 60,
    staleTime: 5 * 60_000,
  });
  // The end of an episode with a next one, or of a movie: the picture moves aside for the card.
  const postPlay = showUpNext || showMovieEnd;
  const stayInEpisode = () => {
    setCountdown(null);
    if (!ended) setUpNextDismissed(true);
  };
  const playSuggestion = () => {
    if (suggestion.data) onPlayItem('movie', suggestion.data.id);
  };
  // Behind the small picture: the next episode's (or the suggested movie's) picture.
  const postPlayPicture = next ? imageUrl(next.stillPath ?? item.data?.showBackdrop, 'w1280') : imageUrl(suggestion.data?.backdropPath ?? item.data?.backdrop, 'w1280');
  // Ready before it is needed: the next episode starts without waiting for its details.
  useEffect(() => {
    if (postPlay && next) void qc.prefetchQuery({ queryKey: ['play-item', 'episode', next.id], queryFn: () => loadItem('episode', next.id), staleTime: 60_000, gcTime: 120_000 });
  }, [postPlay, next, qc]);
  useEffect(() => {
    if (ended) return;
    // While casting, Vidalune's TV player counts down and starts the next episode itself.
    if (nearEnd && !upNextDismissed && next && getPrefs().autoplayNext && !cast.active) setCountdown((c) => c ?? getPrefs().autoplayCountdown);
    // Seeking back out of the last seconds cancels a running countdown.
    if (!nearEnd) setCountdown(null);
  }, [nearEnd, upNextDismissed, next, ended, cast.active]);

  // ---------------------------------------------------------------- skip intro / credits
  const skipModes = { recap: accountPrefs.data?.skipRecap ?? accountPrefs.data?.skipIntro ?? 'ask', intro: accountPrefs.data?.skipIntro ?? 'ask', credits: accountPrefs.data?.skipCredits ?? 'ask' };
  const skip = streamSrc && !askResume && !error ? skipAt(item.data?.segments, file?.id, time, skipModes) : null;
  // Skipped automatically once, then watched again (seeked back into it): offer the button instead.
  const askSkip = skip && (skip.mode === 'ask' || autoSkipped.current.has(skip.kind)) ? skip : null;
  const doSkip = useCallback(
    (s: SkipAction, automatic: boolean) => {
      // Always skipping credits that end the episode: straight on to the next one when autoplay is on.
      if (automatic && s.kind === 'credits' && s.toNext && next && getPrefs().autoplayNext) {
        // While casting, the TV starts the next episode itself.
        if (castingRef.current) return;
        goNext();
        return;
      }
      if (automatic) setSkipNotice({ kind: s.kind, back: time });
      seekTo(s.to);
    },
    [next, goNext, seekTo, time],
  );
  useEffect(() => {
    if (!skip || skip.mode !== 'always' || autoSkipped.current.has(skip.kind)) return;
    autoSkipped.current.add(skip.kind);
    doSkip(skip, true);
  }, [skip, doSkip]);
  useEffect(() => {
    if (!skipNotice) return;
    const t = setTimeout(() => setSkipNotice(null), 5000);
    return () => clearTimeout(t);
  }, [skipNotice]);

  // ---------------------------------------------------------------- auto-next countdown
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      goNext();
      return;
    }
    // Paused before the end: the countdown waits too (it carries on when playback resumes).
    if (!playing && !ended) return;
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, goNext, playing, ended]);

  // ---------------------------------------------------------------- save on leave
  const saveStateRef = useRef({ offset, total: totalDuration });
  saveStateRef.current = { offset, total: totalDuration };
  useEffect(() => {
    const onHide = () => {
      const v = videoRef.current;
      const { offset: o, total } = saveStateRef.current;
      if (v && item.data && startedRef.current && !v.ended && savesOnLeave(o + v.currentTime, savedPosRef.current)) void saveSpot(item.data, o + v.currentTime, total || v.duration, true);
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      onHide();
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['movie'] });
      void qc.invalidateQueries({ queryKey: ['show'] });
    };
  }, [item.data, qc]);

  // ---------------------------------------------------------------- fullscreen state
  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    // While minimized the keyboard belongs to the page the user is browsing.
    if (mini) return;
    const onKey = (e: KeyboardEvent) => {
      // The report window handles its own keys (Escape closes it, not the player).
      if (reportOpen) return;
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const v = videoRef.current;
      poke();
      switch (e.key) {
        case ' ':
        case 'k':
        case 'K':
          if ((e.target as HTMLElement)?.tagName === 'BUTTON' && e.key === ' ') return;
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
        case 'j':
          e.preventDefault();
          seekBy(-seekStep);
          break;
        case 'ArrowRight':
        case 'l':
          e.preventDefault();
          seekBy(seekStep);
          break;
        case 'ArrowUp':
          e.preventDefault();
          applyVolume(Math.min(1, (v?.volume ?? volume) + 0.1), false);
          break;
        case 'ArrowDown':
          e.preventDefault();
          applyVolume(Math.max(0, (v?.volume ?? volume) - 0.1), muted);
          break;
        case 'm':
        case 'M':
          applyVolume(volume, !muted);
          break;
        case 'f':
        case 'F':
          toggleFullscreen();
          break;
        case 'i':
        case 'I':
          minimize();
          break;
        case '?':
          setShowHelp((h) => !h);
          break;
        case 'c':
        case 'C': {
          if (!subs.length) break;
          const idx = subs.findIndex((s) => s.key === subKey);
          chooseSubtitle(idx + 1 < subs.length ? subs[idx + 1]!.key : null);
          break;
        }
        case 'n':
        case 'N':
          if (next) goNext();
          break;
        case 's':
        case 'S':
          if (skip) doSkip(skip, false);
          break;
        case 'Escape':
          if (showHelp) setShowHelp(false);
          else if (menu) setMenu(null);
          else if (!document.fullscreenElement) exit();
          break;
        default:
          if (/^[0-9]$/.test(e.key) && totalDuration) seekTo((totalDuration * Number(e.key)) / 10);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mini, poke, togglePlay, seekBy, seekStep, seekTo, applyVolume, toggleFullscreen, minimize, chooseSubtitle, goNext, exit, subs, subKey, next, menu, showHelp, reportOpen, volume, muted, totalDuration, skip, doSkip]);


  // ---------------------------------------------------------------- render
  const loadError = item.error ?? playback.error;
  if (loadError || (item.data && !file)) {
    return (
      <div className={mini ? MINI_CLASSES + ' items-center gap-3 px-3 text-sm sm:flex sm:aspect-auto sm:h-auto sm:p-4' : 'fixed inset-0 z-50 grid place-items-center bg-black px-6 text-center'}>
        {mini ? (
          <>
            <TriangleAlert className="size-5 shrink-0 text-amber" />
            <p className="min-w-0 flex-1 truncate">{loadError ? errorMessage(loadError) : t('player.noMediaFile')}</p>
            <button type="button" onClick={exit} className="grid size-9 place-items-center rounded-full hover:bg-white/10" aria-label={t('player.close')}><X className="size-4" /></button>
          </>
        ) : (
        <div>
          <TriangleAlert className="mx-auto size-10 text-amber" />
          <h1 className="mt-4 font-display text-2xl font-semibold">{t('player.cannotPlayItem')}</h1>
          <p className="mt-2 text-muted">{loadError ? errorMessage(loadError) : t('player.noMediaFileRescan')}</p>
          <button type="button" onClick={exit} className="mt-6 h-10 rounded-lg bg-raised px-4">{t('common.goBack')}</button>
        </div>
        )}
      </div>
    );
  }

  // Files that cannot play here are explained up front instead of failing (unless the viewer tries anyway).
  const blocked = Boolean(info && info.decision.mode === 'unsupported' && prefs.showCompatibilityWarnings && !tryAnyway);
  const showUnavailable = Boolean(info?.analysis && (blocked || decodeFailed));
  const showWarning = info && info.decision.compatible === false && prefs.showCompatibilityWarnings && !warningDismissed && !error && !showUnavailable;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const fileAudio = file?.audioTracks ?? [];
  const canSwitchAudio = audioTracks.length > 1;
  const showUi = !postPlay && (controlsVisible || !playing || menu !== null);

  return (
    <div
      ref={wrapRef}
      className={castBar ? `${CAST_BAR_CLASSES} select-none` : mini ? `${MINI_CLASSES} select-none` : `fixed inset-0 z-50 bg-black text-ink select-none [--player-controls:10rem] ${showUi || postPlay ? '' : 'cursor-none'}`}
      onMouseMove={mini ? undefined : poke}
      onTouchStart={mini ? undefined : poke}
      role={mini ? 'region' : undefined}
      aria-label={castBar ? t('player.castRemote') : mini ? t('player.miniPlayer') : undefined}
    >
      {!mini && showUnavailable && info && (
        <PlaybackUnavailable
          analysis={
            decodeFailed && info.analysis.mode !== 'unsupported'
              ? {
                  ...info.analysis,
                  mode: 'unsupported',
                  components: { ...info.analysis.components, video: { status: 'fail', note: t('player.errors.decodeError') } },
                  summary: [t('player.errors.couldNotPlay'), t('player.errors.noTranscoding')],
                }
              : info.analysis
          }
          onBack={exit}
          onTryAnyway={blocked ? () => setTryAnyway(true) : undefined}
          onNext={next ? goNext : undefined}
        />
      )}

      {/* Behind the shrunken picture at the end: the next episode's picture, fading in. */}
      {!mini && (next || isMovie) && (
        <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700 ${postPlay ? 'opacity-100' : 'opacity-0'}`}>
          {postPlay && postPlayPicture && <img src={postPlayPicture} alt="" className="h-full w-full scale-105 object-cover blur-[2px]" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/35" />
        </div>
      )}

      {info && streamSrc && !blocked && (
        <video
          key={`${streamSrc}#${reloadKey}`}
          ref={videoRef}
          src={hlsUrl && HLS_SUPPORT === 'mse' ? undefined : (streamSrc ?? undefined)}
          crossOrigin="anonymous"
          // Chrome on Android puts its own cast button over every video (it cannot be pressed in
          // this player and does not go away): off. Casting gets Vidalune's own button.
          disableRemotePlayback
          className={
            mini
              ? `h-full w-28 shrink-0 cursor-pointer bg-black object-cover sm:w-full sm:object-contain ${castBar ? 'hidden' : ''}`
              : `relative h-full w-full origin-top-left transition-[translate,scale,opacity,border-radius] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${revealed ? 'opacity-100' : 'opacity-0'} ${
                  postPlay ? 'translate-x-[4vw] translate-y-[8vh] scale-[0.62] cursor-pointer object-top sm:translate-y-[7vh] sm:scale-[0.36] sm:rounded-3xl sm:bg-black sm:object-center sm:shadow-2xl sm:ring-1 sm:ring-white/15' : ''
                }`
          }
          preload="metadata"
          playsInline
          // The artwork only before the first picture of this title: a stream restarted later (after a
          // seek or an audio switch) shows black, or the last picture, never the artwork again.
          poster={revealed ? undefined : (imageUrl(item.data?.backdrop, 'w1280') ?? undefined)}
          onLoadedMetadata={onLoadedMetadata}
          onLoadedData={() => {
            setRevealed(true);
            setFrozen(false);
          }}
          onDurationChange={() => !live && setDuration(videoRef.current?.duration ?? 0)}
          onTimeUpdate={onTimeUpdate}
          onPlay={() => {
            setPlaying(true);
            checkElsewhere();
            // Playing again after the end cancels the countdown; resuming from a pause continues it.
            if (ended) setCountdown(null);
            setEnded(false);
            poke();
          }}
          onPause={onPause}
          onWaiting={() => (videoRef.current?.readyState ?? 0) < HAVE_FUTURE_DATA && setBuffering(true)}
          onLoadStart={() => switchEvent({ type: 'loading' })}
          onPlaying={() => {
            setBuffering(false);
            switchEvent({ type: 'ready' });
          }}
          onCanPlay={() => {
            setBuffering(false);
            switchEvent({ type: 'ready' });
          }}
          onSeeking={() => setActiveTrack(null)}
          onSeeked={() => {
            selectSubtitle(subKeyRef.current);
            const v = videoRef.current;
            if (v && item.data && startedRef.current) void saveSpot(item.data, offset + v.currentTime, totalDuration || v.duration);
          }}
          onEnded={onEnded}
          onError={onError}
          onClick={() => {
            if (mini) onRestore();
            // The small picture at the end: back to the credits, full size.
            else if (showMovieEnd) setMovieEndDismissed(true);
            else if (postPlay) stayInEpisode();
            else if (menu) setMenu(null);
            else togglePlay();
          }}
          onDoubleClick={mini ? undefined : toggleFullscreen}
        >
          {subs.map((s) => (
            // Live streams start at `offset`, so their cues are shifted by the server to match.
            <track
              key={s.key}
              data-subtitle-key={s.key}
              kind="subtitles"
              // A fetched subtitle comes as it is (`delay=0`): the overlay shifts it by the correction, which can change while watching.
              src={((url) => (cueOffset > 0 ? withParam(url, 'offset', cueOffset.toFixed(3)) : url))(withParam(s.url, 'delay', '0'))}
              label={s.label}
              srcLang={s.language ?? undefined}
              onLoadCapture={(e) => {
                trackLoads.current.set(e.currentTarget.getAttribute('src') ?? '', 'loaded');
                selectSubtitle(subKeyRef.current);
              }}
              onErrorCapture={(e) => {
                trackLoads.current.set(e.currentTarget.getAttribute('src') ?? '', 'error');
                selectSubtitle(subKeyRef.current);
              }}
            />
          ))}
        </video>
      )}
      <canvas ref={freezeRef} aria-hidden className={`pointer-events-none absolute inset-0 h-full w-full bg-black object-contain ${frozen && !mini && !postPlay ? '' : 'hidden'}`} />

      {!mini && !postPlay && !cast.active && ((subStatus === 'loading' && subLoadingShown) || subStatus === 'error') && (
        <div className="pointer-events-none absolute inset-x-0 bottom-28 z-10 flex justify-center px-4" role="status">
          <span className={`rounded-full bg-black/70 px-4 py-2 text-sm ${subStatus === 'error' ? 'text-red-300' : 'text-white/90'}`}>
            {subStatus === 'error' ? t('player.subtitleFailed') : t('player.subtitleLoading')}
          </span>
        </div>
      )}

      {/* The chosen subtitle stays selected while minimized; it is only not drawn on the small video. */}
      {!mini && !postPlay && <SubtitleOverlay video={activeTrack?.stream === streamSrc && activeTrack?.load === reloadKey ? activeTrack.video : null} track={activeTrack?.stream === streamSrc && activeTrack?.load === reloadKey ? activeTrack.track : null} delay={subDelay + cueShift} prefs={prefs} controlsVisible={showUi} />}

      {/* While casting, phone and computer get the same big remote. On a computer a dark layer used to lie over the
          normal controls, which then looked switched off although they still worked. */}
      {!mini && cast.active && item.data && (
        <CastRemote
          title={item.data.title}
          subtitle={item.data.subtitle}
          device={cast.device}
          backdrop={imageUrl(item.data.backdrop, 'w1280')}
          poster={imageUrl(item.data.poster, 'w500')}
          time={cast.time}
          duration={totalDuration}
          playing={cast.playing}
          volume={cast.volume}
          muted={cast.muted}
          audio={fileAudio.map((track) => ({ id: track.index, label: [languageLabel(track.language) || track.languageName || track.title || t('playback.unknown'), channelLabel(track.channels)].filter(Boolean).join(' '), selected: info?.decision.audioIndex === track.index }))}
          subtitles={[{ id: null, label: t('player.off'), selected: !subKey }, ...subs.map((track) => ({ id: track.key, label: subtitleName(track), selected: subKey === track.key }))]}
          onSeek={seekTo}
          onTogglePlay={togglePlay}
          onBack={minimize}
          onStop={cast.stop}
          onVolume={(value) => applyVolume(value, cast.muted)}
          onToggleMute={() => applyVolume(cast.volume, !cast.muted)}
          onSelectAudio={selectServerAudio}
          onSelectSubtitle={chooseSubtitle}
        />
      )}
      {!mini && !cast.active && !askResume && loading && !error && !showUnavailable && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-4">
            <Spinner className="size-10" />
            {switching && !stalled && (
              <p className="rounded-lg bg-black/60 px-4 py-2 text-sm font-medium text-ink" role="status">
                {t(switchLabel(switching.reason))}
              </p>
            )}
            {stalled && streamSrc && (
              <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-xl bg-black/70 px-5 py-4 text-center text-sm backdrop-blur" role="status">
                <p className="text-ink/85">{t('player.slow')}</p>
                <button type="button" onClick={retry} className="flex h-9 items-center gap-2 rounded-lg bg-raised px-4">
                  <RotateCcw className="size-4" /> {t('common.tryAgain')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!mini && error && (
        <div className="absolute inset-0 grid place-items-center bg-black/85 px-6 text-center">
          <div className="max-w-lg">
            <TriangleAlert className="mx-auto size-10 text-amber" />
            <h2 className="mt-4 font-display text-2xl font-semibold">{t('player.problem')}</h2>
            <p className="mt-2 text-muted">{error}</p>
            <div className="mt-6 flex justify-center gap-3">
              <button type="button" onClick={exit} className="h-10 rounded-lg bg-raised px-4">{t('common.goBack')}</button>
              {!errorGone && (
                <button type="button" onClick={retry} className="flex h-10 items-center gap-2 rounded-lg bg-button px-4 font-semibold text-button-ink">
                  <RotateCcw className="size-4" /> {t('common.tryAgain')}
                </button>
              )}
              {next && (
                <button type="button" onClick={goNext} className="h-10 rounded-lg bg-raised px-4">{t('player.nextEpisode')}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {!mini && showWarning && (
        <div className="absolute top-20 left-1/2 z-10 flex w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 items-start gap-3 rounded-xl border border-amber/30 bg-black/80 px-4 py-3 text-sm backdrop-blur">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber" />
          <p className="flex-1 text-ink/85">
            {t('player.mayNotPlay', { reasons: info!.decision.reasons.join('; ') })}
          </p>
          <button type="button" className="text-muted hover:text-ink" onClick={() => setWarningDismissed(true)}>{t('common.dismiss')}</button>
        </div>
      )}

      {/* Skip intro / credits: bottom right, clear of centred subtitles; shown while the part plays. */}
      {!mini && seekFlash && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 flex -translate-y-1/2 justify-center" aria-live="polite">
          <span className="rounded-full bg-black/60 px-5 py-2 font-display text-2xl font-semibold tabular-nums backdrop-blur sm:text-3xl">{seekFlash.total > 0 ? `+${seekFlash.total}` : `−${Math.abs(seekFlash.total)}`}</span>
        </div>
      )}
      {!mini && askSkip && !postPlay && !showUnavailable && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            doSkip(askSkip, false);
          }}
          className="absolute right-4 bottom-40 z-20 sm:right-8 flex h-11 items-center gap-2 rounded-lg border border-white/25 bg-black/70 px-4 font-semibold backdrop-blur sm:h-14 sm:px-6 sm:text-lg transition hover:bg-white hover:text-black"
        >
          <SkipForward className="size-4" /> {askSkip.kind === 'recap' ? t('player.skipRecap') : askSkip.kind === 'intro' ? t('player.skipIntro') : t('player.skipCredits')}
        </button>
      )}
      {!mini && skipNotice && !showUpNext && (
        <div className="absolute right-4 bottom-40 z-20 sm:right-8 flex items-center gap-3 rounded-lg bg-black/70 px-4 py-2.5 text-sm backdrop-blur" role="status">
          <span>{skipNotice.kind === 'recap' ? t('player.recapSkipped') : skipNotice.kind === 'intro' ? t('player.introSkipped') : t('player.creditsSkipped')}</span>
          <button
            type="button"
            onClick={() => {
              autoSkipped.current.add('intro').add('credits');
              seekTo(skipNotice.back);
              setSkipNotice(null);
            }}
            className="font-semibold text-accent hover:underline"
          >
            {t('common.undo')}
          </button>
        </div>
      )}

      {/* Next episode: at the credits (or the last seconds), with Watch credits and a filling Next episode button. */}
      {showUpNext && next && (
        <UpNext
          next={next}
          countdown={countdown}
          countdownTotal={prefs.autoplayCountdown}
          running={playing || ended}
          credits={creditsPlaying(item.data?.segments, file?.id, time)}
          ended={ended}
          onPlay={goNext}
          onStay={stayInEpisode}
          onEpisodes={exit}
        />
      )}
      {showMovieEnd && <WatchThisToo suggestion={suggestion.data ?? null} onPlay={playSuggestion} onStay={() => setMovieEndDismissed(true)} onBack={exit} />}
      {!mini && ended && !next && !isMovie && !error && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black/60">
          <div className="text-center">
            <p className="font-display text-2xl font-semibold">{t('player.finished')}</p>
            <div className="mt-4 flex justify-center gap-3">
              <button type="button" onClick={() => { setEnded(false); if (live && offset > 0) restartAt(0); else { const v = videoRef.current; if (v) { v.currentTime = 0; void v.play(); } } }} className="flex h-10 items-center gap-2 rounded-lg bg-raised px-4">
                <RotateCcw className="size-4" /> {t('player.watchAgain')}
              </button>
              <Link to={item.data?.backHref ?? '/'} className="flex h-10 items-center rounded-lg bg-button px-4 font-semibold text-button-ink">{t('common.done')}</Link>
            </div>
          </div>
        </div>
      )}

      {!mini && askResume && item.data && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/60 px-6" role="dialog" aria-label={t('player.resumePlayback')}>
          <div className="w-full max-w-xs rounded-2xl border border-line bg-surface/95 p-5 text-center shadow-2xl backdrop-blur">
            <p className="font-display text-lg font-semibold">{t('player.resumeFrom', { time: formatClock(suggestedStart) })}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" autoFocus onClick={() => setStartChoice(suggestedStart)} className="h-10 flex-1 rounded-lg bg-button font-semibold text-button-ink">{t('player.resume')}</button>
              <button type="button" onClick={() => setStartChoice(0)} className="h-10 flex-1 rounded-lg bg-raised">{t('player.startOver')}</button>
            </div>
          </div>
        </div>
      )}

      {!mini && item.data?.kind === 'episode' && (
        <SegmentReport
          episodeId={item.data.id}
          position={time}
          found={reportFound(item.data.segments, file?.id)}
          open={reportOpen}
          onClose={() => setReportOpen(false)}
        />
      )}

      {!mini && showHelp && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/60 px-6" role="dialog" aria-label={t('player.keyboardShortcuts')} onClick={() => setShowHelp(false)}>
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface/95 p-5 shadow-2xl backdrop-blur" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-display text-lg font-semibold">{t('player.keyboardShortcuts')}</p>
              <button type="button" onClick={() => setShowHelp(false)} className="grid size-8 place-items-center rounded-full hover:bg-raised" aria-label={t('common.close')}><X className="size-4" /></button>
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {SHORTCUTS.map(([keys, action]) => (
                <div key={keys} className="contents">
                  <dt><kbd className="rounded bg-raised px-1.5 py-0.5 font-mono text-xs">{keys}</kbd></dt>
                  <dd className="text-ink/85">{t(action)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      {/* Top bar */}
      <div className={`absolute inset-x-0 top-0 items-center gap-3 ${mini ? 'hidden' : 'flex'} bg-gradient-to-b from-black/80 to-transparent px-4 pt-4 pb-12 transition-opacity duration-300 sm:px-8 sm:pt-6 sm:pb-16 ${showUi ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <button type="button" onClick={exit} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('common.back')}>
          <ArrowLeft className="size-5 sm:size-7" />
        </button>
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-semibold sm:text-2xl">{item.data?.title}</p>
          {item.data?.subtitle && <p className="truncate text-sm text-ink/70 sm:text-base">{item.data.subtitle}</p>}
        </div>
        {info?.analysis && (
          <PlaybackBadge
            analysis={info.analysis}
            subtitle={(() => {
              const active = subs.find((x) => x.key === subKey);
              return active ? `${subtitleName(active)} · ${active.kind === 'embedded' ? t('player.embedded') : active.kind === 'online' ? t('onlineSubs.tag') : t('player.file')}` : null;
            })()}
          />
        )}
        {/* Top right, like the app: shown as soon as the browser can cast; the list searches for Chromecasts itself.
            The playback badge, when there, already pushes itself and this button to the right. */}
        {(cast.supported || cast.active) && (
          <button
            type="button"
            onClick={() => {
              if (cast.active) return cast.stop();
              // Nothing played here yet (still loading, or "resume?" open): the TV starts at the resume point.
              const at = startedRef.current ? currentTime() : (pendingSeekRef.current ?? start);
              if (askResume) setStartChoice(at);
              void cast.start(at);
            }}
            className={`${info?.analysis ? '' : 'ml-auto '}grid size-10 shrink-0 place-items-center rounded-full hover:bg-white/10 sm:size-12 ${cast.active ? 'text-accent' : ''}`}
            aria-label={cast.active ? t('player.castStop') : t('player.cast')}
            aria-pressed={cast.active}
            aria-busy={cast.connecting}
            title={cast.active ? t('player.castStop') : t('player.cast')}
          >
            {cast.connecting ? <Spinner className="size-5 sm:size-7" /> : <Cast className="size-5 sm:size-7" />}
          </button>
        )}
      </div>
      {/* Picking a Chromecast takes a few seconds before the TV answers: said here, whether or not the controls show. */}
      {(cast.connecting || cast.preparing) && !mini && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-20 z-[61] flex justify-center px-4 sm:top-24">
          <span className="flex items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-sm text-ink ring-1 ring-white/10 backdrop-blur">
            <Spinner className="size-4" />
            {cast.preparing ? t('player.castPreparing') : t('player.castConnecting')}
          </span>
        </div>
      )}

      {/* Bottom controls */}
      <div
        className={`absolute inset-x-0 bottom-0 ${mini || cast.active ? 'hidden' : ''} bg-gradient-to-t from-black/90 via-black/50 to-transparent px-4 pt-16 pb-4 transition-opacity duration-300 sm:px-8 sm:pt-24 sm:pb-7 ${showUi ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Seek bar */}
        <div
          className="group relative h-5 sm:h-7"
          // Pointer events: the mouse hovering or dragging, and a finger dragging on a touch screen.
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = Math.min(Math.max(0, e.clientX - r.left), r.width);
            setSeekHover({ x, w: r.width, t: totalDuration ? (x / r.width) * totalDuration : 0 });
          }}
          onPointerLeave={() => setSeekHover(null)}
          onPointerUp={(e) => {
            if (e.pointerType !== 'mouse') setSeekHover(null);
          }}
        >
          <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/20 transition-all group-hover:h-1.5 sm:h-1.5 sm:group-hover:h-2.5">
            {live && offset > 0 && totalDuration > 0 && (
              <div className="absolute inset-y-0 bg-white/30" style={{ left: `${(offset / totalDuration) * 100}%`, width: `${Math.max(0, ((buffered - offset) / totalDuration) * 100)}%` }} />
            )}
            {!(live && offset > 0) && <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${totalDuration ? (buffered / totalDuration) * 100 : 0}%` }} />}
            <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${totalDuration ? Math.min(100, (time / totalDuration) * 100) : 0}%` }} />
          </div>
          {seekHover && totalDuration > 0 && <SeekPreview fileId={fileId} x={seekHover.x} width={seekHover.w} time={seekHover.t} />}
          <input
            type="range"
            className="seek absolute inset-0 h-full w-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            min={0}
            max={totalDuration || 0}
            step={0.1}
            value={Math.min(time, totalDuration || 0)}
            aria-label={t('player.seek')}
            aria-valuetext={formatClock(time)}
            onChange={(e) => {
              const to = Number(e.target.value);
              setTime(to);
              seekTo(to);
            }}
          />
        </div>

        {/* On phones the buttons on the right move to a second row, so every control fits on screen. */}
        <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 sm:mt-3 sm:flex-nowrap sm:gap-3">
          <button type="button" onClick={togglePlay} className="grid size-11 place-items-center rounded-full hover:bg-white/10 sm:size-14" aria-label={playing ? t('player.pause') : t('player.play')}>
            {playing ? <Pause className="size-6 fill-current sm:size-9" /> : <Play className="size-6 fill-current sm:size-9" />}
          </button>
          <button type="button" onClick={() => seekBy(-seekStep)} className="relative grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('player.backSeconds', { seconds: seekStep })} title={t('player.backSeconds', { seconds: seekStep })}>
            <RotateCcw className="size-5 sm:size-7" />
            <span className="pointer-events-none absolute text-[9px] font-semibold sm:text-[10px]" aria-hidden="true">{seekStep}</span>
          </button>
          <button type="button" onClick={() => seekBy(seekStep)} className="relative grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('player.forwardSeconds', { seconds: seekStep })} title={t('player.forwardSeconds', { seconds: seekStep })}>
            <RotateCw className="size-5 sm:size-7" />
            <span className="pointer-events-none absolute text-[9px] font-semibold sm:text-[10px]" aria-hidden="true">{seekStep}</span>
          </button>
          <div className="group/vol hidden items-center sm:flex">
            <button type="button" onClick={() => applyVolume(volume, !muted)} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={muted ? t('player.unmute') : t('player.shortcuts.mute')}>
              <VolumeIcon className="size-5 sm:size-7" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => applyVolume(Number(e.target.value), Number(e.target.value) === 0)}
              className="w-0 accent-[var(--color-accent)] opacity-0 transition-all group-hover/vol:w-24 group-hover/vol:opacity-100 focus-visible:w-24 sm:group-hover/vol:w-32 sm:focus-visible:w-32 focus-visible:opacity-100"
              aria-label={t('player.volume')}
            />
          </div>
          <span className="ml-1 text-sm whitespace-nowrap text-ink/80 tabular-nums sm:ml-3 sm:text-lg">
            {formatClock(time)} <span className="text-ink/40">/ {formatClock(totalDuration)}</span>
          </span>

          <div className="relative ml-auto flex shrink-0 items-center gap-1">
            {next && (
              <button type="button" onClick={goNext} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('player.nextEpisode')} title={t('player.nextEpisodeTitle')}>
                <SkipForward className="size-5 sm:size-7" />
              </button>
            )}
            <button type="button" onClick={() => setMenu(menu === 'subs' ? null : 'subs')} className={`grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12 ${subKey ? 'text-accent' : ''}`} aria-label={t('playback.subtitles')} title={t('player.subtitlesTitle')}>
              <Captions className="size-5 sm:size-7" />
            </button>
            {fileAudio.length > 0 && (
              <button type="button" onClick={() => setMenu(menu === 'audio' ? null : 'audio')} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('playback.audio')}>
                <AudioLines className="size-5 sm:size-7" />
              </button>
            )}
            <button type="button" onClick={() => setMenu(menu === 'settings' ? null : 'settings')} className={`grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12 ${speed !== 1 ? 'text-accent' : ''}`} aria-label={t('player.settings')} title={t('player.settings')}>
              <Settings2 className="size-5 sm:size-7" />
            </button>
            <button type="button" onClick={minimize} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={t('player.shortcuts.minimize')} title={t('player.minimizeTitle')}>
              <PictureInPicture2 className="size-5 sm:size-7" />
            </button>
            <button type="button" onClick={toggleFullscreen} className="grid size-10 place-items-center rounded-full hover:bg-white/10 sm:size-12" aria-label={fullscreen ? t('player.exitFullscreen') : t('player.shortcuts.fullscreen')} title={t('player.fullscreenTitle')}>
              {fullscreen ? <Minimize className="size-5 sm:size-7" /> : <Maximize className="size-5 sm:size-7" />}
            </button>

            {menu && (
              <div className="absolute right-0 bottom-12 max-h-[min(75vh,calc(100dvh-7rem))] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto sm:bottom-16 rounded-xl border border-line bg-surface/95 py-2 shadow-2xl backdrop-blur" role="menu">
                {menu === 'subs' && (
                  <>
                    <p className="px-4 pt-1 pb-2 text-xs text-faint">{t('playback.subtitles')}</p>
                    <MenuItem active={subKey === null} onClick={() => chooseSubtitle(null)}>{t('player.off')}</MenuItem>
                    {subs.map((s) => (
                      <div key={s.key} className="flex items-center">
                        <div className="min-w-0 flex-1">
                          <MenuItem active={subKey === s.key} onClick={() => chooseSubtitle(s.key)}>
                            {subtitleName(s)}
                            {s.forced && ` (${t('media.forced').toLowerCase()})`}
                            <span className="ml-2 text-xs text-faint">{s.kind === 'embedded' ? t('player.embedded') : s.kind === 'online' ? t('onlineSubs.tag') : t('player.file')}</span>
                          </MenuItem>
                        </div>
                        {s.kind === 'online' && s.removable && (
                          <button type="button" onClick={() => removeSubtitle.mutate(s)} className="mr-2 grid size-8 shrink-0 place-items-center rounded-full text-faint hover:bg-raised hover:text-ink" aria-label={t('onlineSubs.remove', { name: subtitleName(s) })} title={t('onlineSubs.remove', { name: subtitleName(s) })}>
                            <X className="size-4" />
                          </button>
                        )}
                      </div>
                    ))}
                    {subs.length === 0 && <p className="px-4 py-2 text-sm text-muted">{t('player.noSubtitles')}</p>}
                    {info?.onlineSubtitles && file && (
                      <OnlineSubtitles
                        fileId={file.id}
                        defaultLanguage={defaultOnlineLanguage(langPrefs.current.subtitleLanguage, langPrefs.current.subtitleFallback, getPrefs().subtitleLanguage, currentLanguage())}
                        activeKey={subKey}
                        onChosen={addSubtitle}
                      />
                    )}
                    {file && !cast.active && (
                      <ImproveSubtitles fileId={file.id} defaultLanguage={defaultOnlineLanguage(langPrefs.current.subtitleLanguage, langPrefs.current.subtitleFallback, getPrefs().subtitleLanguage, currentLanguage())} onResult={applyImproved} />
                    )}
                    {(file?.embeddedSubtitles.some((s) => !s.textBased) ?? false) && (
                      <p className="px-4 pt-2 text-xs text-faint">{t('player.imageSubtitles')}</p>
                    )}
                    <div className="mt-2 space-y-3 border-t border-line/60 px-4 pt-3 pb-1">
                      {cast.active && <CastSubtitleSettings />}
                      {!cast.active && <>
                      <Segmented label={t('subtitleStyle.size')} value={prefs.subtitleSize} onChange={(v) => setPrefs({ subtitleSize: v })} options={[['small', 'S'], ['medium', 'M'], ['large', 'L'], ['xlarge', 'XL']]} />
                      <Segmented label={t('subtitleStyle.color')} value={prefs.subtitleColor} onChange={(v) => setPrefs({ subtitleColor: v })} options={[['white', t('subtitleStyle.white')], ['yellow', t('subtitleStyle.yellow')]]} />
                      <Segmented label={t('subtitleStyle.background')} value={prefs.subtitleBackground} onChange={(v) => setPrefs({ subtitleBackground: v })} options={[['none', t('subtitleStyle.none')], ['translucent', t('player.dim')], ['solid', t('player.solid')]]} />
                      <Segmented label={t('subtitleStyle.edge')} value={prefs.subtitleEdge} onChange={(v) => setPrefs({ subtitleEdge: v })} options={[['shadow', t('player.shadow')], ['outline', t('subtitleStyle.outline')], ['none', t('subtitleStyle.none')]]} />
                      <Stepper
                        label={t('subtitleStyle.position')}
                        value={prefs.subtitlePosition === 0 ? t('subtitleStyle.bottom') : `+${prefs.subtitlePosition}%`}
                        onMinus={() => setPrefs({ subtitlePosition: Math.max(0, prefs.subtitlePosition - 5) })}
                        onPlus={() => setPrefs({ subtitlePosition: Math.min(20, prefs.subtitlePosition + 5) })}
                      />
                      <Stepper
                        label={t('player.sync')}
                        value={subDelay === 0 ? t('player.inSync') : `${subDelay > 0 ? '+' : ''}${subDelay.toLocaleString(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`}
                        hint={t('player.syncHint')}
                        onMinus={() => changeDelay(Math.round((subDelay - 0.5) * 10) / 10)}
                        onPlus={() => changeDelay(Math.round((subDelay + 0.5) * 10) / 10)}
                        onReset={subDelay !== 0 ? () => changeDelay(0) : undefined}
                      />
                      </>}
                    </div>
                  </>
                )}
                {menu === 'audio' && (
                  <>
                    <p className="px-4 pt-1 pb-2 text-xs text-faint">{t('player.audioTrack')}</p>
                    {canSwitchAudio && !live
                      ? audioTracks.map((track, i) => (
                          <MenuItem key={track.id || i} active={track.enabled} onClick={() => { selectNativeAudio(track.id); setMenu(null); }}>
                            {track.label || fileAudio[i]?.title || languageLabel(fileAudio[i]?.language ?? track.language) || fileAudio[i]?.languageName || track.language || t('player.track', { n: i + 1 })}
                          </MenuItem>
                        ))
                      : fileAudio.map((a) => (
                          <MenuItem key={a.index} active={info?.decision.audioIndex === a.index} onClick={() => { selectServerAudio(a.index); setMenu(null); }}>
                            {[languageLabel(a.language) || a.languageName || a.title || t('playback.unknown'), channelLabel(a.channels)].filter(Boolean).join(' ')}
                            <span className="ml-2 text-xs text-faint">{[a.title && a.title !== a.languageName ? a.title : null, codecName(a.codec)].filter(Boolean).join(' · ')}</span>
                          </MenuItem>
                        ))}
                    <div className="mt-2 space-y-3 border-t border-line/60 px-4 pt-3 pb-1">
                      <Segmented label={t('settings.audio.sound')} value={prefs.audioOutput} onChange={(v) => changeAudioPrefs({ audioOutput: v })} options={[['stereo', t('media.stereo')], ['surround', t('settings.audio.surround')]]} />
                      <Segmented label={t('settings.audio.voices')} value={audioModeOf(prefs)} onChange={(v) => changeAudioPrefs(audioModePrefs(v))} options={AUDIO_MODES.map((m) => [m, t(`player.voiceModesShort.${m}`)])} />
                    </div>
                    {info?.decision.note && <p className="px-4 pt-2 text-xs text-faint">{info.decision.note}</p>}
                  </>
                )}
                {menu === 'settings' && (
                  <>
                    <p className="px-4 pt-1 pb-2 text-xs text-faint">{t('player.settings')}</p>
                    <div className="space-y-3 px-4 pb-2">
                      <Segmented
                        label={t('player.speed')}
                        value={String(speed)}
                        onChange={(v) => {
                          const n = Number(v);
                          setSpeed(n);
                          if (videoRef.current) videoRef.current.playbackRate = n;
                        }}
                        options={SPEEDS.map((n) => [String(n), `${n.toLocaleString(intlLocale())}×`] as [string, string])}
                      />
                      {/* Casting: the TV decides how it plays. */}
                      {!cast.active && (
                        <div>
                          <Segmented
                            label={`${t('player.quality.title')} · ${qualityText(prefs.quality, info?.quality, qualityNames)}`}
                            value={prefs.quality}
                            onChange={(v) => changeAudioPrefs({ quality: v })}
                            options={QUALITIES.map((q) => [q, qualityName(q, qualityNames)])}
                          />
                          {info?.quality?.limited && info.quality.choice === prefs.quality && <p className="pt-1 text-xs text-faint">{t('player.quality.limited')}</p>}
                        </div>
                      )}
                      <Toggle label={t('settings.playback.autoplay')} checked={prefs.autoplayNext} onChange={(v) => setPrefs({ autoplayNext: v })} />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        setShowHelp(true);
                      }}
                      className="flex w-full items-center gap-3 border-t border-line/60 px-4 pt-3 pb-1 text-left text-sm hover:text-accent"
                    >
                      <Keyboard className="size-4 shrink-0" /> {t('player.keyboardShortcuts')}
                      <kbd className="ml-auto rounded bg-raised px-1.5 font-mono text-xs text-muted">?</kbd>
                    </button>
                    {item.data?.kind === 'episode' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenu(null);
                          setReportOpen(true);
                        }}
                        className="flex w-full items-center gap-3 px-4 pt-2 pb-1 text-left text-sm hover:text-accent"
                      >
                        <Flag className="size-4 shrink-0" /> {t('player.reportMenu')}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {castBar && item.data && (
        <CastBar
          title={item.data.title}
          subtitle={item.data.subtitle}
          device={cast.device}
          poster={imageUrl(item.data.poster, 'w342')}
          time={cast.time}
          duration={totalDuration}
          playing={cast.playing}
          onSeek={seekTo}
          onTogglePlay={togglePlay}
          onRestore={onRestore}
          onStop={() => {
            cast.stop();
            exit();
          }}
        />
      )}
      {mini && !castBar && (
        <MiniBar
          title={item.data?.title ?? ''}
          subtitle={item.data?.subtitle ?? null}
          playing={playing}
          loading={loading}
          problem={error ?? (showUnavailable ? t('player.cannotPlayHere') : null)}
          progress={totalDuration ? Math.min(1, time / totalDuration) : 0}
          onTogglePlay={togglePlay}
          onRestore={onRestore}
          onClose={exit}
        />
      )}
    </div>
  );
}

/**
 * Floating player: bottom-right card on larger screens, a compact bar along the bottom edge on
 * phones. The <video> stays the same element as in the full player.
 */
/** Minimized while casting: a bar along the bottom of every page, rising into view. */
const CAST_BAR_CLASSES =
  'fixed inset-x-0 bottom-0 z-50 h-[4.5rem] border-t border-line bg-surface/95 text-ink shadow-[0_-10px_30px_rgb(0_0_0/0.45),0_-2px_20px_rgb(139_108_255/0.18)] backdrop-blur animate-bar-up sm:h-20';

const MINI_CLASSES =
  'fixed z-50 flex h-16 items-center overflow-hidden rounded-xl bg-black text-ink shadow-2xl ring-1 ring-white/10 inset-x-2 bottom-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:block sm:h-auto sm:w-[22rem] sm:aspect-video';

interface RemoteChoice { id: number | string | null; label: string; selected: boolean }

/** How long the cast remote takes to slide down (it slides up in the same time, see index.css). */
const REMOTE_SLIDE_MS = 340;

function CastRemote({
  title,
  subtitle,
  device,
  backdrop,
  poster,
  time,
  duration,
  playing,
  volume,
  muted,
  audio,
  subtitles,
  onSeek,
  onTogglePlay,
  onBack,
  onStop,
  onVolume,
  onToggleMute,
  onSelectAudio,
  onSelectSubtitle,
}: {
  title: string;
  subtitle: string | null;
  device: string | null;
  backdrop: string | null;
  poster: string | null;
  time: number;
  duration: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  audio: RemoteChoice[];
  subtitles: RemoteChoice[];
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  /** Leaves the remote for the cast bar; the TV keeps playing. */
  onBack: () => void;
  onStop: () => void;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
  onSelectAudio: (id: number) => void;
  onSelectSubtitle: (id: string | null) => void;
}) {
  const { t } = useT();
  const [sheet, setSheet] = useState<null | 'volume' | 'tracks' | 'more'>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef<number | null>(null);
  const seekValue = scrub ?? time;
  const close = () => setSheet(null);
  // Slides up into view, and down again before going back to the page (the cast bar).
  const [leaving, setLeaving] = useState(false);
  const back = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(onBack, REMOTE_SLIDE_MS);
  };
  const action = 'flex min-h-14 min-w-20 flex-col items-center justify-center gap-1 rounded-xl px-3 text-xs text-ink/80 transition hover:bg-white/10 active:bg-white/15';

  return (
    <div className={`fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-bg ${leaving ? 'translate-y-full transition-transform duration-[340ms] ease-[cubic-bezier(0.55,0,0.85,0.4)]' : 'animate-sheet-up'}`} role="region" aria-label={t('player.castRemote')}>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {backdrop && <img src={backdrop} alt="" className="h-[58vh] w-full object-cover opacity-35" />}
        <div className="absolute inset-0 bg-gradient-to-b from-bg/30 via-bg/70 to-bg" />
      </div>
      <div className="relative flex min-h-dvh flex-col px-5" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))', paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <header className="relative flex items-center justify-center gap-2 py-3 text-center">
          <button type="button" onClick={back} className="absolute left-0 grid size-10 place-items-center rounded-full hover:bg-white/10" aria-label={t('player.closeRemote')} title={t('player.closeRemote')}>
            <ChevronDown className="size-6" />
          </button>
          <Cast className="size-4 text-accent" />
          <div className="min-w-0">
            <p className="text-[10px] font-semibold tracking-wide text-faint uppercase">{t('player.casting')}</p>
            <p className="max-w-[70vw] truncate text-sm font-semibold">{device ?? t('player.casting')}</p>
          </div>
        </header>

        <main className="flex flex-1 flex-col items-center justify-center py-4 text-center">
          {poster ? <img src={poster} alt="" className="mb-5 max-h-[34vh] w-auto max-w-[48vw] rounded-xl object-contain shadow-2xl ring-1 ring-white/10" /> : <div className="mb-5 grid h-44 w-32 place-items-center rounded-xl bg-raised text-faint"><Cast className="size-10" /></div>}
          <h1 className="max-w-xl font-display text-2xl font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-7 w-full max-w-xl">
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={1}
              value={Math.min(seekValue, duration || 0)}
              onChange={(event) => { const value = Number(event.target.value); scrubRef.current = value; setScrub(value); }}
              onPointerUp={() => { if (scrubRef.current !== null) onSeek(scrubRef.current); scrubRef.current = null; setScrub(null); }}
              onKeyUp={() => { if (scrubRef.current !== null) onSeek(scrubRef.current); scrubRef.current = null; setScrub(null); }}
              aria-label={t('player.seek')}
              aria-valuetext={formatClock(seekValue)}
              className="h-8 w-full accent-[var(--color-accent)]"
            />
            <div className="flex justify-between text-xs tabular-nums text-muted"><span>{formatClock(seekValue)}</span><span>{formatClock(duration)}</span></div>
          </div>
          <div className="mt-7 flex items-center justify-center gap-5 sm:gap-8">
            <button type="button" onClick={() => onSeek(Math.max(0, time - 10))} className="grid size-14 place-items-center rounded-full text-ink/90 hover:bg-white/10" aria-label={t('player.backSeconds', { seconds: 10 })}>
              <span className="relative"><RotateCcw className="size-6" /><span className="absolute inset-0 grid place-items-center text-[9px] font-bold">10</span></span>
            </button>
            <button type="button" onClick={onTogglePlay} className="grid size-[4.5rem] place-items-center rounded-full bg-ink text-bg shadow-lg transition hover:bg-white" aria-label={playing ? t('player.pause') : t('player.play')}>
              {playing ? <Pause className="size-8 fill-current" /> : <Play className="ml-1 size-8 fill-current" />}
            </button>
            <button type="button" onClick={() => onSeek(Math.min(duration, time + 10))} className="grid size-14 place-items-center rounded-full text-ink/90 hover:bg-white/10" aria-label={t('player.forwardSeconds', { seconds: 10 })}>
              <span className="relative"><RotateCw className="size-6" /><span className="absolute inset-0 grid place-items-center text-[9px] font-bold">10</span></span>
            </button>
          </div>
        </main>

        <footer className="border-t border-line/70 pt-3">
          <div className="flex items-center justify-around">
            <button type="button" className={action} onClick={() => setSheet(sheet === 'volume' ? null : 'volume')} aria-label={t('player.volume')}>
              {muted || volume === 0 ? <VolumeX className="size-5" /> : volume < 0.5 ? <Volume1 className="size-5" /> : <Volume2 className="size-5" />}
              <span>{t('player.volume')}</span>
            </button>
            <button type="button" className={action} onClick={() => setSheet(sheet === 'tracks' ? null : 'tracks')} aria-label={t('player.audioSubtitles')}>
              <Captions className="size-5" /><span>{t('player.audioSubtitles')}</span>
            </button>
            <button type="button" className={action} onClick={() => setSheet(sheet === 'more' ? null : 'more')} aria-label={t('player.more')}>
              <MoreHorizontal className="size-5" /><span>{t('player.more')}</span>
            </button>
          </div>
        </footer>
      </div>

      {sheet && <div className="fixed inset-0 z-[70] flex items-end bg-black/55" onClick={close}>
        <section className="w-full rounded-t-2xl border-t border-line bg-surface px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-lg font-semibold">{sheet === 'volume' ? t('player.volume') : sheet === 'tracks' ? t('player.audioSubtitles') : t('player.more')}</h2><button type="button" onClick={close} className="grid size-11 place-items-center rounded-full hover:bg-raised" aria-label={t('common.close')}><X className="size-5" /></button></div>
          {sheet === 'volume' && <div className="flex items-center gap-3">
            <button type="button" onClick={onToggleMute} className="grid size-12 shrink-0 place-items-center rounded-full hover:bg-raised" aria-label={muted ? t('player.unmute') : t('player.mute')}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </button>
            <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(event) => onVolume(Number(event.target.value))} className="w-full accent-[var(--color-accent)]" aria-label={t('player.volume')} />
          </div>}
          {sheet === 'tracks' && <div className="max-h-[50vh] space-y-4 overflow-y-auto">
            <section><h3 className="mb-2 text-xs font-semibold text-faint">{t('player.audioTrack')}</h3>{audio.length ? audio.map((choice) => <button key={choice.id} type="button" onClick={() => { onSelectAudio(Number(choice.id)); close(); }} className={`block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm ${choice.selected ? 'bg-raised text-accent' : 'text-ink hover:bg-raised'}`}>{choice.label}</button>) : <p className="text-sm text-muted">{t('player.noAudioTracks')}</p>}</section>
            <section><h3 className="mb-2 text-xs font-semibold text-faint">{t('playback.subtitles')}</h3>{subtitles.map((choice) => <button key={String(choice.id)} type="button" onClick={() => { onSelectSubtitle(choice.id === null ? null : String(choice.id)); close(); }} className={`block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm ${choice.selected ? 'bg-raised text-accent' : 'text-ink hover:bg-raised'}`}>{choice.label}</button>)}</section>
            <CastSubtitleSettings />
          </div>}
          {sheet === 'more' && <button type="button" onClick={() => { close(); onStop(); }} className="min-h-12 w-full rounded-lg bg-danger/15 px-4 text-left font-semibold text-danger hover:bg-danger/25">{t('player.stopCasting')}</button>}
        </section>
      </div>}
    </div>
  );
}

/**
 * Minimized while casting: what plays on the TV, along the bottom of every page. The poster (with the
 * sign for full screen) and the title open the big remote again; on a computer also 10 s back/forward,
 * the timeline and stop; on a phone play/pause and a thin line with how far it is.
 */
function CastBar({ title, subtitle, device, poster, time, duration, playing, onSeek, onTogglePlay, onRestore, onStop }: {
  title: string;
  subtitle: string | null;
  device: string | null;
  poster: string | null;
  time: number;
  duration: number;
  playing: boolean;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onRestore: () => void;
  onStop: () => void;
}) {
  const { t } = useT();
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? time;
  const ghost = 'grid size-10 shrink-0 place-items-center rounded-full border-2 border-outline text-ink transition hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const play = (
    <button type="button" onClick={onTogglePlay} className="grid size-11 shrink-0 place-items-center rounded-full bg-button text-button-ink shadow-glow transition hover:bg-button-strong" aria-label={playing ? t('player.pause') : t('player.play')}>
      {playing ? <Pause className="size-5 fill-current" /> : <Play className="ml-0.5 size-5 fill-current" />}
    </button>
  );
  return (
    <div className="relative flex h-full items-center gap-3 px-3 sm:gap-5 sm:px-6">
      <button type="button" onClick={onRestore} className="group relative size-12 shrink-0 overflow-hidden rounded-lg bg-raised ring-1 ring-white/10" aria-label={t('player.openFull')} title={t('player.openFull')}>
        {poster ? <img src={poster} alt="" className="size-full object-cover" /> : <Cast className="mx-auto size-5 text-faint" />}
        <span className="absolute inset-0 grid place-items-center bg-black/40 transition group-hover:bg-black/55"><Maximize2 className="size-5 text-white" /></span>
      </button>
      <button type="button" onClick={onRestore} className="min-w-0 flex-1 text-left sm:w-64 sm:flex-none">
        <span className="block truncate text-sm font-semibold">{[title, subtitle].filter(Boolean).join(' · ')}</span>
        <span className="flex items-center gap-1.5 truncate text-xs text-accent"><Cast className="size-3.5 shrink-0" />{device ?? t('player.casting')}</span>
      </button>
      <div className="hidden min-w-0 flex-1 items-center justify-center gap-3 sm:flex">
        <button type="button" onClick={() => onSeek(Math.max(0, time - 10))} className={ghost} aria-label={t('player.backSeconds', { seconds: 10 })}><RotateCcw className="size-4" /></button>
        {play}
        <button type="button" onClick={() => onSeek(Math.min(duration, time + 10))} className={ghost} aria-label={t('player.forwardSeconds', { seconds: 10 })}><RotateCw className="size-4" /></button>
        <span className="ml-2 text-xs tabular-nums text-muted">{formatClock(shown)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={1}
          value={Math.min(shown, duration || 0)}
          onChange={(event) => setScrub(Number(event.target.value))}
          onPointerUp={() => { if (scrub !== null) onSeek(scrub); setScrub(null); }}
          onKeyUp={() => { if (scrub !== null) onSeek(scrub); setScrub(null); }}
          aria-label={t('player.seek')}
          aria-valuetext={formatClock(shown)}
          className="w-full max-w-md accent-[var(--color-accent)]"
        />
        <span className="text-xs tabular-nums text-muted">{formatClock(duration)}</span>
      </div>
      <div className="sm:hidden">{play}</div>
      <button type="button" onClick={onStop} className={`${ghost} hidden sm:grid`} aria-label={t('player.stopCasting')} title={t('player.stopCasting')}><Square className="size-3.5 fill-current" /></button>
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10 sm:hidden" aria-hidden>
        <div className="h-full bg-accent" style={{ width: `${duration ? Math.min(1, time / duration) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function MiniBar({ title, subtitle, playing, loading, problem, progress, onTogglePlay, onRestore, onClose }: {
  title: string;
  subtitle: string | null;
  playing: boolean;
  loading: boolean;
  problem: string | null;
  progress: number;
  onTogglePlay: () => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  useT();
  const button = 'grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none';
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 pr-1 pl-3 sm:absolute sm:inset-x-0 sm:bottom-0 sm:bg-gradient-to-t sm:from-black/90 sm:via-black/60 sm:to-transparent sm:px-2 sm:pt-8 sm:pb-2">
      <button type="button" onClick={onRestore} className="min-w-0 flex-1 text-left" title={t('player.openFull')}>
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className={`block truncate text-xs ${problem ? 'text-amber' : 'text-ink/70'}`}>{problem ?? subtitle ?? (loading ? t('common.loadingDots') : '\u00a0')}</span>
      </button>
      <button type="button" onClick={onTogglePlay} className={button} aria-label={playing ? t('player.pause') : t('player.play')}>
        {loading && !problem ? <Spinner className="size-4" /> : playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
      </button>
      <button type="button" onClick={onRestore} className={button} aria-label={t('player.openFull')} title={t('player.openFull')}>
        <Maximize2 className="size-4" />
      </button>
      <button type="button" onClick={onClose} className={button} aria-label={t('player.close')} title={t('player.stopAndClose')}>
        <X className="size-4" />
      </button>
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/15" aria-hidden>
        <div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

function MenuItem({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={active} onClick={onClick} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-raised">
      <Check className={`size-4 shrink-0 ${active ? 'text-accent' : 'invisible'}`} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div>
      <p className="pb-1 text-xs text-faint">{label}</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`flex-1 rounded-md px-1 py-1 text-xs ${value === v ? 'bg-button font-semibold text-button-ink' : 'bg-raised hover:bg-line'}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Stepper({ label, value, hint, onMinus, onPlus, onReset }: { label: string; value: string; hint?: string; onMinus: () => void; onPlus: () => void; onReset?: () => void }) {
  return (
    <div>
      <p className="pb-1 text-xs text-faint">
        {label}
        {hint && <span className="ml-1 text-faint/70">({hint})</span>}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" onClick={onMinus} className="grid size-7 place-items-center rounded-md bg-raised text-sm hover:bg-line" aria-label={t('player.decrease', { label })}>−</button>
        <span className="flex-1 text-center text-xs tabular-nums">{value}</span>
        <button type="button" onClick={onPlus} className="grid size-7 place-items-center rounded-md bg-raised text-sm hover:bg-line" aria-label={t('player.increase', { label })}>+</button>
        {onReset && (
          <button type="button" onClick={onReset} className="ml-1 rounded-md px-2 py-1 text-xs text-muted hover:text-ink">{t('browse.reset')}</button>
        )}
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 text-left text-sm">
      <span>
        {label}
        {hint && <span className="block text-xs text-faint">{hint}</span>}
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-ink transition ${checked ? 'left-[1.125rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}
