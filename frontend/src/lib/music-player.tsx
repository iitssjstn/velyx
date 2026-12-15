import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { errorMessage } from './api';
import { t } from '../i18n';
import {
  appendRadio,
  cycleRepeat,
  emptyQueue,
  enqueue,
  musicApi,
  musicSource,
  nextIndex,
  playList,
  previousIndex,
  queuedIds,
  removeAt,
  toggleShuffle,
  wantsMore,
  type MusicTrack,
  type QueueState,
  type RadioSeed,
} from './music';

/** A track counts as played after this long, or after half of it when it is shorter. */
export const PLAYED_AFTER_SEC = 30;
/** "Previous" within the first seconds goes to the track before; later it starts this one again. */
const RESTART_AFTER_SEC = 3;
const VOLUME_KEY = 'velyx.music.volume';
const AUTOPLAY_KEY = 'velyx.music.autoplay';

function storedAutoplay(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(AUTOPLAY_KEY) !== '0';
  } catch {
    return true;
  }
}

/** The music pages, where the player bar is shown. */
export function inMusicSection(pathname: string): boolean {
  return pathname === '/music' || pathname.startsWith('/music/');
}

export interface MusicPlayerState {
  queue: QueueState;
  current: MusicTrack | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  /** Seconds into the current track. */
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  /** What the radio plays from, while a radio plays. */
  radio: RadioSeed | null;
  /** At the end of a list, similar music plays on (remembered per browser). */
  autoplay: boolean;
}

export interface MusicPlayer extends MusicPlayerState {
  play: (tracks: MusicTrack[], startId?: number | null) => void;
  playNext: (tracks: MusicTrack[]) => void;
  addToQueue: (tracks: MusicTrack[]) => void;
  jumpTo: (position: number) => void;
  remove: (position: number) => void;
  toggle: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  stop: () => void;
  /** Plays a radio from a track, album or artist: tracks from the library that fit, endlessly. */
  startRadio: (seed: RadioSeed) => Promise<void>;
  toggleAutoplay: () => void;
}

const Context = createContext<MusicPlayer | null>(null);

export function useMusicPlayer(): MusicPlayer {
  const player = useContext(Context);
  if (!player) throw new Error('useMusicPlayer outside MusicPlayerProvider');
  return player;
}

/** The player when the page has one (the bar along the bottom is also drawn where there is none, as in tests of the layout). */
export function useOptionalMusicPlayer(): MusicPlayer | null {
  return useContext(Context);
}

/** The music player for the whole site: one audio element, the queue, and the controls on the lock screen. */
export function MusicPlayerProvider({ children, audio: given }: { children: ReactNode; audio?: HTMLAudioElement }) {
  const audio = useMemo(() => given ?? new Audio(), [given]);
  const [queue, setQueue] = useState<QueueState>(emptyQueue);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => {
    const saved = Number(typeof localStorage !== 'undefined' ? localStorage.getItem(VOLUME_KEY) : NaN);
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [muted, setMuted] = useState(false);
  const [radio, setRadio] = useState<RadioSeed | null>(null);
  const [autoplay, setAutoplay] = useState(storedAutoplay);
  // Asking the radio for more (one question at a time), and whether the list ended while it was asked.
  const fetching = useRef(false);
  const endedWaiting = useRef(false);
  const radioRef = useRef(radio);
  radioRef.current = radio;
  // Goes up each time a track is started on purpose, so the same track can start again, and
  // shuffling or taking a track out of the queue (both move the place) does not restart it.
  const [starts, setStarts] = useState(0);
  // A converted stream starts where it was asked to: its own clock counts from there.
  const offset = useRef(0);
  const converted = useRef(false);
  const sources = useRef(new Map<number, Promise<{ url: string; direct: boolean }>>());
  const counted = useRef<number | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const current = queue.tracks[queue.index] ?? null;
  const position = offset.current + time;

  const sourceOf = useCallback((track: MusicTrack) => {
    let found = sources.current.get(track.id);
    if (!found) {
      found = musicApi.playback(track.id).then(async (info) => ({ url: await musicSource(info, window.location.origin), direct: info.direct }));
      found.catch(() => sources.current.delete(track.id));
      sources.current.set(track.id, found);
      // Tokens expire: forget an answer after a while.
      setTimeout(() => sources.current.delete(track.id), 10 * 60_000);
    }
    return found;
  }, []);

  const load = useCallback(
    async (track: MusicTrack, startAt = 0, autoplay = true) => {
      setLoading(true);
      setError(null);
      try {
        const source = await sourceOf(track);
        if (queueRef.current.tracks[queueRef.current.index]?.id !== track.id) return;
        converted.current = !source.direct;
        const url = new URL(source.url, window.location.origin);
        if (!source.direct && startAt > 0) url.searchParams.set('start', startAt.toFixed(2));
        offset.current = source.direct ? 0 : startAt;
        audio.src = url.toString();
        if (source.direct && startAt > 0) audio.currentTime = startAt;
        setTime(source.direct ? startAt : 0);
        if (autoplay) await audio.play();
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return;
        setError(err instanceof Error && err.message === 'direct' ? t('music.directRequired') : errorMessage(err));
        setLoading(false);
      }
    },
    [audio, sourceOf],
  );

  // A new current track: load it (and the next one ahead, so it starts at once).
  const currentId = current?.id ?? null;
  const currentStart = useRef(0);
  useEffect(() => {
    if (!current) {
      audio.removeAttribute('src');
      audio.load();
      return;
    }
    counted.current = null;
    setDuration(current.durationSec ?? 0);
    void load(current, currentStart.current);
    currentStart.current = 0;
    const after = queueRef.current.tracks[queueRef.current.index + 1];
    if (after) void sourceOf(after).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another track starts
  }, [currentId, starts]);

  const goTo = useCallback((index: number | null) => {
    if (index === null) {
      audio.pause();
      setPlaying(false);
      return;
    }
    if (index === queueRef.current.index) {
      // The same track again (repeat one, previous at the start).
      void load(queueRef.current.tracks[index]!, 0);
      return;
    }
    setQueue((q) => ({ ...q, index }));
    setStarts((n) => n + 1);
  }, [audio, load]);

  // The audio element's own events.
  useEffect(() => {
    const onTime = () => setTime(audio.currentTime);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onPlaying = () => setLoading(false);
    const onWaiting = () => setLoading(true);
    const onMeta = () => {
      if (!converted.current && Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onEnded = () => {
      const next = nextIndex(queueRef.current, true);
      if (next === null && fetching.current) endedWaiting.current = true;
      goTo(next);
    };
    const onError = () => {
      if (!audio.getAttribute('src')) return;
      setLoading(false);
      setError(t('music.cannotPlay'));
    };
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [audio, goTo]);

  useEffect(() => {
    audio.volume = volume;
    audio.muted = muted;
  }, [audio, volume, muted]);

  // Counted as played once (for "Recently played" and an artist's most played).
  useEffect(() => {
    if (!current || counted.current === current.id || !playing) return;
    const enough = Math.min(PLAYED_AFTER_SEC, (current.durationSec ?? PLAYED_AFTER_SEC * 2) / 2);
    if (position < enough) return;
    counted.current = current.id;
    void musicApi.played(current.id).catch(() => undefined);
  }, [current, position, playing]);

  // Radio, or "keep playing" at the end of a list: more tracks that fit come in before the list runs out.
  const more = useCallback(async () => {
    const q = queueRef.current;
    const track = q.tracks[q.index];
    if (!track || fetching.current) return;
    fetching.current = true;
    try {
      const seed = radioRef.current ?? { kind: 'track' as const, id: track.id };
      const { tracks } = await musicApi.radio(seed, queuedIds(queueRef.current));
      // The radio has nothing left: no more questions until something else plays.
      if (!tracks.length) return;
      setQueue((current) => appendRadio(current, tracks));
      if (endedWaiting.current) {
        endedWaiting.current = false;
        setQueue((current) => ({ ...current, index: Math.min(current.index + 1, current.tracks.length - 1) }));
        setStarts((n) => n + 1);
      }
    } catch {
      // Not now (offline, server busy): tried again at the next track.
    } finally {
      fetching.current = false;
    }
  }, []);
  const keepPlaying = autoplay || radio !== null;
  useEffect(() => {
    if (wantsMore(queue, keepPlaying)) void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when another track plays or the queue changes
  }, [queue.index, queue.tracks.length, queue.repeat, keepPlaying]);

  const seek = useCallback(
    (seconds: number) => {
      const track = queueRef.current.tracks[queueRef.current.index];
      if (!track) return;
      const to = Math.max(0, Math.min(seconds, (track.durationSec ?? seconds) - 0.5));
      if (converted.current) void load(track, to, !audio.paused || playing);
      else {
        audio.currentTime = to;
        setTime(to);
      }
    },
    [audio, load, playing],
  );

  const player: MusicPlayer = {
    queue,
    current,
    playing,
    loading,
    error,
    position,
    duration,
    volume,
    muted,
    radio,
    autoplay,
    play: (tracks, startId = null) => {
      setRadio(null);
      endedWaiting.current = false;
      setQueue((q) => playList(q, tracks, startId));
      setStarts((n) => n + 1);
    },
    playNext: (tracks) => setQueue((q) => enqueue(q, tracks, true)),
    addToQueue: (tracks) => setQueue((q) => enqueue(q, tracks, false)),
    jumpTo: (index) => goTo(index),
    remove: (index) => setQueue((q) => removeAt(q, index)),
    toggle: () => {
      if (!current) return;
      if (audio.paused) {
        if (error) void load(current, position);
        else void audio.play().catch(() => undefined);
      } else audio.pause();
    },
    pause: () => audio.pause(),
    next: () => goTo(nextIndex(queueRef.current, false)),
    previous: () => (position > RESTART_AFTER_SEC ? seek(0) : goTo(previousIndex(queueRef.current))),
    seek,
    setVolume: (v) => {
      const value = Math.max(0, Math.min(1, v));
      setVolumeState(value);
      setMuted(false);
      try {
        localStorage.setItem(VOLUME_KEY, String(value));
      } catch {
        // Private browsing: the volume is not remembered.
      }
    },
    toggleMute: () => setMuted((m) => !m),
    toggleShuffle: () => setQueue((q) => toggleShuffle(q)),
    cycleRepeat: () => setQueue((q) => ({ ...q, repeat: cycleRepeat(q.repeat) })),
    stop: () => {
      audio.pause();
      setRadio(null);
      endedWaiting.current = false;
      setQueue(emptyQueue);
      setPlaying(false);
      setError(null);
    },
    startRadio: async (seed) => {
      setError(null);
      setLoading(true);
      try {
        const { tracks } = await musicApi.radio(seed);
        if (!tracks.length) {
          setLoading(false);
          setError(t('music.radioEmpty'));
          return;
        }
        endedWaiting.current = false;
        setRadio(seed);
        setQueue((q) => playList({ ...q, shuffle: false, repeat: 'off' }, tracks, tracks[0]!.id));
        setStarts((n) => n + 1);
      } catch (err) {
        setLoading(false);
        setError(errorMessage(err));
        throw err;
      }
    },
    toggleAutoplay: () => {
      setAutoplay((on) => {
        try {
          localStorage.setItem(AUTOPLAY_KEY, on ? '0' : '1');
        } catch {
          // Private browsing: not remembered.
        }
        return !on;
      });
    },
  };
  const ref = useRef(player);
  ref.current = player;

  // The controls of the phone's lock screen, the keyboard's media keys and the browser.
  useEffect(() => {
    const session = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    if (!session) return;
    if (!current) {
      session.metadata = null;
      return;
    }
    if (typeof MediaMetadata !== 'undefined') {
      session.metadata = new MediaMetadata({
        title: current.title,
        artist: current.artist,
        album: current.album,
        artwork: current.cover ? [{ src: new URL(current.cover, window.location.origin).toString(), sizes: '512x512' }] : [],
      });
    }
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => ref.current.toggle()],
      ['pause', () => ref.current.pause()],
      ['nexttrack', () => ref.current.next()],
      ['previoustrack', () => ref.current.previous()],
      ['seekto', (d) => d.seekTime !== undefined && ref.current.seek(d.seekTime)],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Not every browser knows every action.
      }
    }
  }, [current]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    navigator.mediaSession.playbackState = current ? (playing ? 'playing' : 'paused') : 'none';
  }, [current, playing]);

  // A film or episode starts: the music pauses.
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith('/play/')) audio.pause();
  }, [audio, pathname]);

  // Room for the bar along the bottom (only on the music pages, where it is shown).
  const barShown = Boolean(current) && inMusicSection(pathname);
  useEffect(() => {
    document.documentElement.classList.toggle('has-music-bar', barShown);
    return () => document.documentElement.classList.remove('has-music-bar');
  }, [barShown]);

  return <Context.Provider value={player}>{children}</Context.Provider>;
}
