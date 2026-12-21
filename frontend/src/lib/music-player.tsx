import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { api, errorMessage } from './api';
import { useOptionalAuth } from './auth';
import {
  RemoteLink,
  browserName,
  controlled,
  livePosition,
  newDeviceId,
  queueFromTake,
  remoteState,
  takeCommand,
  tapDevice,
  type RemoteCommand,
  type RemoteDevice,
} from './musicRemote';
import { t } from '../i18n';
import { useMusicCast } from './music-cast';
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

/** This tab's id in the list of devices (kept while the tab is open, also over a reload). */
const DEVICE_KEY = 'vidalune.music.device';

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

/** Keep playback controls accessible while requesting a title, including failed requests. */
export function inMusicSection(pathname: string): boolean {
  return pathname === '/music' || pathname.startsWith('/music/') || pathname === '/requests' || pathname.startsWith('/request/');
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
  /** This profile's players (this browser too, marked `self`); the music can be moved or controlled. */
  devices: RemoteDevice[];
  /** The device being controlled from here (null: this browser plays). */
  remote: RemoteDevice | null;
  /** Plays here, moves the music there, or controls that device (like the list of a big streaming service). */
  pickDevice: (device: RemoteDevice) => void;
  /** A Chromecast: this browser can cast (Chrome), whether the music plays there now, and on which. */
  cast: { supported: boolean; on: boolean; device: string | null };
  /** Sends the music to a Chromecast (Chrome's own list opens), or back to this browser. */
  toggleCast: () => void;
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
  const wantsAudio = useRef(false);
  const retried = useRef(false);
  const loadId = useRef(0);
  const pauseLocal = useCallback(() => {
    wantsAudio.current = false;
    audio.pause();
  }, [audio]);
  useEffect(() => () => {
    loadId.current++;
    pauseLocal();
  }, [pauseLocal]);
  const sources = useRef(new Map<number, Promise<{ url: string; direct: boolean }>>());
  const counted = useRef<number | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const current = queue.tracks[queue.index] ?? null;
  // The music on a Chromecast: the page keeps the queue and gives the TV one track at a time.
  const advance = useRef<() => void>(() => undefined);
  const castMusic = useMusicCast(() => advance.current());
  const castLoad = castMusic.load;
  const [castOn, setCastOn] = useState(false);
  const castActive = castOn && castMusic.state.connected;
  const castRef = useRef(castActive);
  castRef.current = castActive;
  const position = castActive ? castMusic.state.time : offset.current + time;

  const sourceOf = useCallback((track: MusicTrack) => {
    let found = sources.current.get(track.id);
    if (!found) {
      found = musicApi.playback(track.id).then(async (info) => ({ url: await musicSource(info, window.location.origin), direct: info.direct }));
      const forget = () => {
        if (sources.current.get(track.id) === found) sources.current.delete(track.id);
      };
      found.catch(forget);
      sources.current.set(track.id, found);
      // Tokens expire: forget an answer after a while.
      setTimeout(forget, 10 * 60_000);
    }
    return found;
  }, []);

  const load = useCallback(
    async (track: MusicTrack, startAt = 0, autoplay = true, recovering = false) => {
      const ticket = ++loadId.current;
      wantsAudio.current = autoplay && !castRef.current;
      if (!recovering) retried.current = false;
      setLoading(true);
      setError(null);
      if (castRef.current) {
        audio.pause();
        try {
          const q = queueRef.current;
          await castLoad(track, startAt, autoplay, q.tracks[q.index + 1] ?? null, link.current?.deviceId ?? null);
        } catch (err) {
          setError(err instanceof Error && err.message === 'direct' ? t('music.directRequired') : errorMessage(err));
        } finally {
          setLoading(false);
        }
        return;
      }
      try {
        const source = await sourceOf(track);
        if (ticket !== loadId.current || castRef.current || queueRef.current.tracks[queueRef.current.index]?.id !== track.id) return;
        converted.current = !source.direct;
        const url = new URL(source.url, window.location.origin);
        if (!source.direct && startAt > 0) url.searchParams.set('start', startAt.toFixed(2));
        offset.current = source.direct ? 0 : startAt;
        audio.src = url.toString();
        if (source.direct && startAt > 0) audio.currentTime = startAt;
        setTime(source.direct ? startAt : 0);
        if (wantsAudio.current) await audio.play();
        else setLoading(false);
      } catch (err) {
        if (ticket !== loadId.current || (err as DOMException)?.name === 'AbortError') return;
        if ((err as DOMException)?.name === 'NotAllowedError') {
          // The browser only plays after a click on this page (music sent here from another device).
          setError(t('music.remote.tapToPlay'));
          setLoading(false);
          return;
        }
        setError(err instanceof Error && err.message === 'direct' ? t('music.directRequired') : errorMessage(err));
        setLoading(false);
      }
    },
    [audio, sourceOf, castLoad],
  );

  // A new current track: load it (and the next one ahead, so it starts at once).
  const currentId = current?.id ?? null;
  const currentStart = useRef(0);
  const startPaused = useRef(false);
  useEffect(() => {
    if (!current) {
      loadId.current++;
      wantsAudio.current = false;
      audio.removeAttribute('src');
      audio.load();
      return;
    }
    counted.current = null;
    setDuration(current.durationSec ?? 0);
    void load(current, currentStart.current, !startPaused.current);
    currentStart.current = 0;
    startPaused.current = false;
    const after = queueRef.current.tracks[queueRef.current.index + 1];
    if (after) void sourceOf(after).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another track starts
  }, [currentId, starts]);

  const goTo = useCallback((index: number | null) => {
    if (index === null) {
      pauseLocal();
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
  }, [pauseLocal, load]);

  // A track ended (here or on the Chromecast): the next one.
  advance.current = () => {
    const next = nextIndex(queueRef.current, true);
    if (next === null && fetching.current) endedWaiting.current = true;
    goTo(next);
  };

  // To the Chromecast or back: the track that plays continues there, from where it is.
  const castBefore = useRef(castActive);
  useEffect(() => {
    if (castBefore.current === castActive) return;
    castBefore.current = castActive;
    // To the TV: from where this browser is; back: from where the TV was.
    const from = castActive ? offset.current + time : castMusic.state.time;
    const wasPlaying = castActive ? playing : castMusic.state.playing;
    if (castActive) audio.pause();
    if (!queueRef.current.tracks[queueRef.current.index]) return;
    currentStart.current = from;
    startPaused.current = !wasPlaying;
    setStarts((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the music moves
  }, [castActive]);
  // The connection with the TV ended: the music is here again.
  useEffect(() => {
    if (!castMusic.state.connected) setCastOn(false);
  }, [castMusic.state.connected]);

  // The audio element's own events.
  useEffect(() => {
    const onTime = () => setTime(audio.currentTime);
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      if (audio.paused && !audio.error) wantsAudio.current = false;
      setPlaying(false);
    };
    const onPlaying = () => setLoading(false);
    const onWaiting = () => setLoading(true);
    const onMeta = () => {
      if (!converted.current && Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onEnded = () => advance.current();
    const onError = () => {
      if (!audio.getAttribute('src') || castRef.current) return;
      const q = queueRef.current;
      const track = q.tracks[q.index];
      // MEDIA_ERR_NETWORK: refresh the direct endpoint and token once, preserving the queue.
      if (audio.error?.code === 2 && track && wantsAudio.current && !retried.current) {
        retried.current = true;
        sources.current.delete(track.id);
        const at = offset.current + (Number.isFinite(audio.currentTime) ? audio.currentTime : 0);
        void load(track, at, true, true);
        return;
      }
      setPlaying(false);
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
  }, [audio, goTo, load]);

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

  const local: Omit<MusicPlayer, 'devices' | 'remote' | 'pickDevice' | 'cast' | 'toggleCast'> = {
    queue,
    current,
    playing: castActive ? castMusic.state.playing : playing,
    loading: castActive ? loading || castMusic.state.loading : loading,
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
      if (castActive) return error ? void load(current, position) : castMusic.toggle();
      if (audio.paused) {
        wantsAudio.current = true;
        if (error) {
          sources.current.delete(current.id);
          void load(current, position);
        } else void audio.play().catch(() => undefined);
      } else pauseLocal();
    },
    pause: () => (castActive ? castMusic.pause() : pauseLocal()),
    next: () => goTo(nextIndex(queueRef.current, false)),
    previous: () => (position > RESTART_AFTER_SEC ? (castActive ? castMusic.seek(0) : seek(0)) : goTo(previousIndex(queueRef.current))),
    seek: (seconds) => (castActive ? castMusic.seek(seconds) : seek(seconds)),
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
      pauseLocal();
      if (castRef.current) castMusic.stop();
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

  // Music on other devices of this profile (and this browser as one of them, for the others).
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const remoteOn = Boolean(user) && user?.profile?.maxAge == null;
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const clock = useRef({ serverNow: 0, receivedAt: 0 });
  const link = useRef<RemoteLink | null>(null);
  const localRef = useRef(local);
  localRef.current = local;
  const apply = useRef<(command: RemoteCommand, from: string) => void>(() => undefined);
  apply.current = (command) => {
    const me = localRef.current;
    switch (command.type) {
      case 'toggle':
        return me.toggle();
      case 'play':
        if (audio.paused) me.toggle();
        return;
      case 'pause':
        return me.pause();
      case 'next':
        return me.next();
      case 'previous':
        return me.previous();
      case 'shuffle':
        return me.toggleShuffle();
      case 'repeat':
        return me.cycleRepeat();
      case 'stop':
        return me.stop();
      case 'seek':
        return me.seek(command.position);
      case 'volume':
        return me.setVolume(command.volume);
      case 'enqueue':
        return command.next ? me.playNext(command.tracks) : me.addToQueue(command.tracks);
      case 'give': {
        const take = takeCommand(queueRef.current, position, playing);
        if (!take || !link.current) return;
        void link.current.send(command.to, take).then(() => {
          // Given to a TV with the Vidalune app that was cast to: the cast session is its now.
          castRef.current = false;
          setCastOn(false);
          me.stop();
        }, () => undefined);
        return;
      }
      case 'take': {
        setRadio(null);
        endedWaiting.current = false;
        setPicked('local');
        currentStart.current = command.position;
        startPaused.current = !command.playing;
        setQueue(queueFromTake(command));
        setStarts((n) => n + 1);
        return;
      }
    }
  };
  useEffect(() => {
    if (!remoteOn || typeof window === 'undefined') return;
    let id: string;
    try {
      id = sessionStorage.getItem(DEVICE_KEY) || newDeviceId();
      sessionStorage.setItem(DEVICE_KEY, id);
    } catch {
      id = newDeviceId();
    }
    const one = new RemoteLink({
      api,
      id,
      name: browserName(navigator.userAgent, (browser, os) => t('music.remote.browserOn', { browser, os })),
      kind: 'web',
      waitSec: 20,
      onView: (view, receivedAt) => {
        clock.current = { serverNow: view.now, receivedAt };
        setDevices(view.devices);
      },
      onCommand: (command, from) => apply.current(command, from),
    });
    link.current = one;
    one.start();
    return () => {
      one.stop();
      link.current = null;
      setDevices([]);
    };
  }, [remoteOn, user?.id]);
  useEffect(() => {
    link.current?.update(remoteState(queue, local.playing, position, duration, volume));
  }, [queue, local.playing, position, duration, volume, devices.length]);
  // A device that is gone is not controlled any more.
  useEffect(() => {
    if (picked && picked !== 'local' && !devices.some((d) => d.id === picked)) setPicked(null);
  }, [devices, picked]);
  const target = controlled(devices, picked, Boolean(current));
  // The time of a device that plays elsewhere runs on here.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!target?.state?.playing) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [target?.state?.playing]);

  const send = (command: RemoteCommand) => {
    if (target && link.current) void link.current.send(target.id, command).catch(() => setPicked(null));
  };
  const sendList = (list: QueueState, startPosition = 0) => {
    const take = takeCommand(list, startPosition, true);
    if (take) send(take);
  };
  const pickDevice = (device: RemoteDevice) => {
    const one = link.current;
    if (!one) return;
    switch (tapDevice(device, target, Boolean(current))) {
      case 'local':
        setPicked('local');
        return;
      case 'pull':
        if (target) void one.send(target.id, { type: 'give', to: one.deviceId }).catch(() => undefined);
        setPicked('local');
        return;
      case 'hand':
        if (target) void one.send(target.id, { type: 'give', to: device.id }).catch(() => undefined);
        setPicked(device.id);
        return;
      case 'move': {
        const take = takeCommand(queueRef.current, position, playing);
        if (take) void one.send(device.id, take).then(() => localRef.current.stop(), () => undefined);
        setPicked(device.id);
        return;
      }
      case 'control':
        setPicked(device.id);
    }
  };

  const cast = { supported: castMusic.state.supported, on: castActive, device: castActive ? castMusic.state.device : null };
  const toggleCast = () => {
    if (castActive) {
      castMusic.stop();
      setCastOn(false);
      return;
    }
    void castMusic.connect().then((ok) => ok && setCastOn(true));
  };
  const state = target?.state ?? null;
  const player: MusicPlayer =
    target && state?.track
      ? {
          ...local,
          queue: { tracks: [state.track, ...state.upNext], original: [state.track, ...state.upNext], index: 0, shuffle: state.shuffle, repeat: state.repeat },
          current: state.track,
          playing: state.playing,
          loading: false,
          error: null,
          position: livePosition(state, clock.current.serverNow, clock.current.receivedAt, Date.now()),
          duration: state.duration,
          volume: state.volume ?? volume,
          muted: false,
          radio: null,
          play: (tracks, startId = null) => sendList(playList(emptyQueue, tracks, startId)),
          playNext: (tracks) => send({ type: 'enqueue', tracks, next: true }),
          addToQueue: (tracks) => send({ type: 'enqueue', tracks, next: false }),
          jumpTo: (index) => {
            for (let i = 0; i < index; i++) send({ type: 'next' });
          },
          remove: () => undefined,
          toggle: () => send({ type: 'toggle' }),
          pause: () => send({ type: 'pause' }),
          next: () => send({ type: 'next' }),
          previous: () => send({ type: 'previous' }),
          seek: (seconds) => send({ type: 'seek', position: Math.max(0, seconds) }),
          setVolume: (v) => send({ type: 'volume', volume: Math.max(0, Math.min(1, v)) }),
          toggleMute: () => undefined,
          toggleShuffle: () => send({ type: 'shuffle' }),
          cycleRepeat: () => send({ type: 'repeat' }),
          stop: () => send({ type: 'stop' }),
          startRadio: async (seed) => {
            const { tracks } = await musicApi.radio(seed);
            if (tracks.length) sendList(playList(emptyQueue, tracks, tracks[0]!.id));
          },
          devices,
          remote: target,
          pickDevice,
          cast,
          toggleCast,
        }
      : { ...local, devices, remote: target?.state?.track ? target : null, pickDevice, cast, toggleCast };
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
    if (pathname.startsWith('/play/')) pauseLocal();
  }, [pauseLocal, pathname]);

  // Room for the bar along the bottom.
  const barShown = Boolean(current) && inMusicSection(pathname);
  useEffect(() => {
    document.documentElement.classList.toggle('has-music-bar', barShown);
    return () => document.documentElement.classList.remove('has-music-bar');
  }, [barShown]);

  return <Context.Provider value={player}>{children}</Context.Provider>;
}
