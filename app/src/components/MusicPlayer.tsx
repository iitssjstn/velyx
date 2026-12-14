import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';
import {
  NoMusicEndpointError,
  countsAsPlayed,
  cycleRepeat,
  emptyQueue,
  enqueue as enqueueTracks,
  musicApi,
  nextIndex,
  playList as playListFrom,
  previousIndex,
  previousRestarts,
  removeAt as removeFromQueue,
  toggleShuffle as shuffleQueue,
  trackSource,
  type MusicTrack,
  type QueueState,
} from '../lib/music';
import { useSession } from '../lib/session';
import { TV } from './screen';

/**
 * One music player for the whole app (phone and tablet; the TV gets music in a later step). It keeps
 * playing in the background and on the lock screen (play/pause and seeking there; Android's media
 * controls of expo-audio have no next/previous, the app's own buttons do). The queue is the
 * website's (lib/music.ts): the next track is loaded when one ends.
 */

export interface MusicState {
  queue: QueueState;
  current: MusicTrack | null;
  playing: boolean;
  /** Finding the server's address or buffering. */
  loading: boolean;
  /** Why the current track does not play, as a key of the translations. */
  problem: 'music.cannotPlay' | 'music.directRequired' | null;
}

export interface MusicTime {
  position: number;
  duration: number;
}

export interface MusicControls {
  playList(tracks: MusicTrack[], startId: number | null, shuffle?: boolean): void;
  enqueue(tracks: MusicTrack[], next: boolean): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  jumpTo(position: number): void;
  removeAt(position: number): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  stop(): void;
}

const StateContext = createContext<MusicState>({ queue: emptyQueue, current: null, playing: false, loading: false, problem: null });
const TimeContext = createContext<MusicTime>({ position: 0, duration: 0 });
const ControlsContext = createContext<MusicControls | null>(null);

export const useMusic = () => useContext(StateContext);
export const useMusicTime = () => useContext(TimeContext);
export function useMusicControls(): MusicControls {
  const controls = useContext(ControlsContext);
  if (!controls) throw new Error('useMusicControls outside MusicPlayerProvider');
  return controls;
}

/** The player's status event (from expo-modules-core's SharedObject, whose types the app cannot resolve). */
type StatusEvents = { addListener(event: 'playbackStatusUpdate', listener: (status: AudioStatus) => void): { remove(): void } };

/** Set by the provider: the video player calls it so music and a film never play at once. */
let pauseForVideo: () => void = () => undefined;
export function pauseMusic(): void {
  pauseForVideo();
}

export function MusicPlayerProvider({ children }: { children: ReactNode }) {
  const { api, serverUrl, signedIn, user } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const playerRef = useRef<AudioPlayer | null>(null);
  const [queue, setQueue] = useState<QueueState>(emptyQueue);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<MusicState['problem']>(null);
  const [time, setTime] = useState<MusicTime>({ position: 0, duration: 0 });
  // Which load is the latest: an older one that finishes later does nothing.
  const loadId = useRef(0);
  const loadedId = useRef<number | null>(null);
  // What was heard of this track (not where it is: a seek does not count), for "played".
  const heard = useRef({ sec: 0, last: 0, reported: false });
  const finishedRef = useRef<() => void>(() => undefined);

  const player = useCallback(() => {
    if (!playerRef.current) {
      const p = createAudioPlayer(null, { updateInterval: 500 });
      (p as unknown as StatusEvents).addListener('playbackStatusUpdate', (status: AudioStatus) => {
        setPlaying(status.playing);
        setTime({ position: status.currentTime, duration: status.duration || 0 });
        if (status.isLoaded) setLoading(status.isBuffering && !status.playing);
        const h = heard.current;
        const step = status.currentTime - h.last;
        if (status.playing && step > 0 && step < 2) h.sec += step;
        h.last = status.currentTime;
        if (status.didJustFinish) finishedRef.current();
      });
      playerRef.current = p;
    }
    return playerRef.current;
  }, []);

  // Playing in the background and on the lock screen, and not mixed with other apps.
  useEffect(() => {
    if (TV) return;
    void setAudioModeAsync({ shouldPlayInBackground: true, interruptionMode: 'doNotMix', playsInSilentMode: true }).catch(() => undefined);
  }, []);

  const load = useCallback(
    async (track: MusicTrack, autoplay = true) => {
      const id = ++loadId.current;
      const p = player();
      p.pause();
      setProblem(null);
      setLoading(true);
      setTime({ position: 0, duration: track.durationSec ?? 0 });
      heard.current = { sec: 0, last: 0, reported: false };
      try {
        const info = await music.playback(track.id);
        const source = await trackSource(api, info, track.cover);
        if (id !== loadId.current) return;
        loadedId.current = track.id;
        // Without the server's own address the app's address plays it: that one needs the sign-in.
        p.replace(info.directPlayback ? { uri: source.uri } : { uri: source.uri, headers: api.headers() });
        if (autoplay) p.play();
        p.setActiveForLockScreen(
          true,
          { title: track.title, artist: track.artist, albumTitle: track.album, ...(source.artworkUrl ? { artworkUrl: source.artworkUrl } : {}) },
          { showSeekForward: true, showSeekBackward: true },
        );
      } catch (err) {
        if (id !== loadId.current) return;
        setLoading(false);
        setProblem(err instanceof NoMusicEndpointError ? 'music.directRequired' : 'music.cannotPlay');
      }
    },
    [api, music, player],
  );

  // A play counts once enough was heard (30 s or half the track), once per track.
  useEffect(() => {
    const h = heard.current;
    const track = queue.tracks[queue.index];
    if (!track || h.reported || !countsAsPlayed(h.sec, track.durationSec)) return;
    h.reported = true;
    void music.played(track.id).catch(() => undefined);
  }, [time, queue, music]);

  const goTo = useCallback(
    (state: QueueState, index: number | null) => {
      const p = playerRef.current;
      if (index === null) {
        // The end of the queue: stopped at the start of the last track.
        p?.pause();
        void p?.seekTo(0).catch(() => undefined);
        return;
      }
      const track = state.tracks[index];
      if (!track) return;
      setQueue({ ...state, index });
      if (track.id === loadedId.current && index === state.index && p) {
        void p.seekTo(0).then(() => p.play()).catch(() => undefined);
        return;
      }
      void load(track);
    },
    [load],
  );

  finishedRef.current = () => goTo(queueRef.current, nextIndex(queueRef.current, true));

  const stop = useCallback(() => {
    loadId.current++;
    loadedId.current = null;
    const p = playerRef.current;
    if (p) {
      p.pause();
      p.clearLockScreenControls();
      p.replace(null);
    }
    setQueue(emptyQueue);
    setPlaying(false);
    setLoading(false);
    setProblem(null);
    setTime({ position: 0, duration: 0 });
  }, []);

  // Another server, signed out, another profile: the music of the one before stops.
  useEffect(() => stop, [serverUrl, signedIn, user?.id, stop]);
  useEffect(
    () => () => {
      playerRef.current?.remove();
      playerRef.current = null;
    },
    [],
  );

  useEffect(() => {
    pauseForVideo = () => playerRef.current?.pause();
    return () => {
      pauseForVideo = () => undefined;
    };
  }, []);

  const controls = useMemo<MusicControls>(
    () => ({
      playList: (tracks, startId, shuffle) => {
        const base = shuffle === undefined ? queueRef.current : { ...queueRef.current, shuffle };
        const state = playListFrom(base, tracks, startId);
        if (state === base) return;
        const track = state.tracks[state.index];
        setQueue(state);
        if (track) void load(track);
      },
      enqueue: (tracks, next) => {
        const before = queueRef.current;
        const state = enqueueTracks(before, tracks, next);
        setQueue(state);
        const track = state.tracks[state.index];
        if (before.index < 0 && track) void load(track);
      },
      toggle: () => {
        const p = playerRef.current;
        const track = queueRef.current.tracks[queueRef.current.index];
        if (!track) return;
        // After a problem (the server was not reachable) the button tries again.
        if (!p || loadedId.current !== track.id) return void load(track);
        if (p.playing) p.pause();
        else p.play();
      },
      next: () => goTo(queueRef.current, nextIndex(queueRef.current, false)),
      previous: () => {
        const p = playerRef.current;
        if (p && previousRestarts(p.currentTime)) return void p.seekTo(0).catch(() => undefined);
        goTo(queueRef.current, previousIndex(queueRef.current));
      },
      seek: (seconds) => {
        const p = playerRef.current;
        if (!p) return;
        heard.current.last = seconds;
        setTime((t) => ({ ...t, position: seconds }));
        void p.seekTo(seconds).catch(() => undefined);
      },
      jumpTo: (position) => goTo(queueRef.current, position),
      removeAt: (position) => setQueue(removeFromQueue(queueRef.current, position)),
      toggleShuffle: () => setQueue(shuffleQueue(queueRef.current)),
      cycleRepeat: () => setQueue({ ...queueRef.current, repeat: cycleRepeat(queueRef.current.repeat) }),
      stop,
    }),
    [goTo, load, stop],
  );

  const state = useMemo<MusicState>(
    () => ({ queue, current: queue.tracks[queue.index] ?? null, playing, loading, problem }),
    [queue, playing, loading, problem],
  );

  return (
    <ControlsContext.Provider value={controls}>
      <StateContext.Provider value={state}>
        <TimeContext.Provider value={time}>{children}</TimeContext.Provider>
      </StateContext.Provider>
    </ControlsContext.Provider>
  );
}
