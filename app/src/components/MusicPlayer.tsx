import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import { CastContext, MediaPlayerIdleReason, MediaPlayerState, useCastDevice, useMediaStatus, useRemoteMediaClient, useStreamPosition } from 'react-native-google-cast';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';
import {
  NoMusicEndpointError,
  appendRadio,
  countsAsPlayed,
  cycleRepeat,
  emptyQueue,
  enqueue as enqueueTracks,
  musicApi,
  nextIndex,
  playList as playListFrom,
  previousIndex,
  previousRestarts,
  queuedIds,
  removeAt as removeFromQueue,
  toggleShuffle as shuffleQueue,
  trackSource,
  wantsMore,
  type MusicTrack,
  type QueueState,
  type RadioSeed,
} from '../lib/music';
import {
  RemoteLink,
  controlled,
  livePosition,
  newDeviceId,
  queueFromTake,
  remoteState,
  takeCommand,
  tapDevice,
  type RemoteCommand,
  type RemoteDevice,
  type RemoteKind,
} from '../lib/musicRemote';
import { castMusicMedia, castTrackId } from '../lib/musicCastMedia';
import { useSession } from '../lib/session';
import { TV } from './screen';

/**
 * One music player for the whole app (phone, tablet and TV). It keeps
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
  problem: 'music.cannotPlay' | 'music.directRequired' | 'music.radioEmpty' | null;
  /** What the radio plays from, while a radio plays. */
  radio: RadioSeed | null;
  /** "Keep playing similar music" at the end of a list (remembered on this device). */
  autoplay: boolean;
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
  /** Plays a radio from a track, album or artist: tracks from the library that fit, endlessly. */
  startRadio(seed: RadioSeed): Promise<void>;
  toggleAutoplay(): void;
}

/** Music on the other devices of this profile: which there are, which one is controlled from here. */
export interface MusicDevices {
  devices: RemoteDevice[];
  /** The device whose music this app shows and controls now (null: this device itself). */
  remote: RemoteDevice | null;
  pickDevice(device: RemoteDevice): void;
  /** A Chromecast: whether the music plays there now, and on which. */
  cast: { on: boolean; device: string | null };
  /** Sends the music to a Chromecast (the list of Chromecasts opens first), or back to this phone. */
  toggleCast(): void;
  /** Asks another device for its music (cast to this TV with the Vidalune app on it): its queue comes here. */
  pull(from: string): void;
}

const AUTOPLAY_KEY = 'vidalune.music.autoplay';
const DEVICE_KEY = 'vidalune.music.device';

const StateContext = createContext<MusicState>({ queue: emptyQueue, current: null, playing: false, loading: false, problem: null, radio: null, autoplay: true });
const TimeContext = createContext<MusicTime>({ position: 0, duration: 0 });
const ControlsContext = createContext<MusicControls | null>(null);
const DevicesContext = createContext<MusicDevices>({ devices: [], remote: null, pickDevice: () => undefined, cast: { on: false, device: null }, toggleCast: () => undefined, pull: () => undefined });

export const useMusic = () => useContext(StateContext);
export const useMusicTime = () => useContext(TimeContext);
export const useMusicDevices = () => useContext(DevicesContext);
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
  const [radio, setRadio] = useState<RadioSeed | null>(null);
  const radioRef = useRef(radio);
  radioRef.current = radio;
  const [autoplay, setAutoplay] = useState(true);
  // Asking the radio for more (one question at a time), and whether the list ended while it was asked.
  const fetching = useRef(false);
  const endedWaiting = useRef(false);
  // The music on a Chromecast (phone and tablet): the app keeps the queue and gives the TV one track at a time.
  const castClient = useRemoteMediaClient();
  const castStatus = useMediaStatus();
  const castDevice = useCastDevice();
  const castPosition = useStreamPosition(1);
  const [castOn, setCastOn] = useState(false);
  const castActive = !TV && castOn && !!castClient;
  const castRef = useRef<typeof castClient>(null);
  castRef.current = castActive ? castClient : null;
  const castTrack = useRef<number | null>(null);

  useEffect(() => {
    void SecureStore.getItemAsync(AUTOPLAY_KEY)
      .then((saved) => setAutoplay(saved !== '0'))
      .catch(() => undefined);
  }, []);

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
    async (track: MusicTrack, autoplay = true, start = 0) => {
      const id = ++loadId.current;
      const p = player();
      p.pause();
      setProblem(null);
      setLoading(true);
      setTime({ position: start, duration: track.durationSec ?? 0 });
      heard.current = { sec: 0, last: start, reported: false };
      const tv = castRef.current;
      if (tv) {
        try {
          const info = await music.playback(track.id);
          if (id !== loadId.current) return;
          const q = queueRef.current;
          const media = castMusicMedia(track, info, q.tracks[q.index + 1] ?? null, link.current?.deviceId ?? null);
          if (!media) throw new NoMusicEndpointError();
          loadedId.current = track.id;
          castTrack.current = track.id;
          await tv.loadMedia({
            mediaInfo: {
              contentUrl: media.contentId,
              contentType: media.contentType,
              streamDuration: media.duration || undefined,
              metadata: { type: 'musicTrack', title: media.title, artist: media.artist, albumTitle: media.album, ...(media.cover ? { images: [{ url: media.cover }] } : {}) },
              customData: media.customData,
            },
            autoplay,
            startTime: start,
          });
          setLoading(false);
        } catch (err) {
          if (id !== loadId.current) return;
          setLoading(false);
          setProblem(err instanceof NoMusicEndpointError ? 'music.directRequired' : 'music.cannotPlay');
        }
        return;
      }
      try {
        const info = await music.playback(track.id);
        const source = await trackSource(api, info, track.cover);
        if (id !== loadId.current) return;
        loadedId.current = track.id;
        // Without the server's own address the app's address plays it: that one needs the sign-in.
        p.replace(info.directPlayback ? { uri: source.uri } : { uri: source.uri, headers: api.headers() });
        if (start > 0) void p.seekTo(start).catch(() => undefined);
        if (autoplay) p.play();
        else setLoading(false);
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
        if (castRef.current) return;
        p?.pause();
        void p?.seekTo(0).catch(() => undefined);
        return;
      }
      const track = state.tracks[index];
      if (!track) return;
      setQueue({ ...state, index });
      if (track.id === loadedId.current && index === state.index && p && !castRef.current) {
        void p.seekTo(0).then(() => p.play()).catch(() => undefined);
        return;
      }
      void load(track);
    },
    [load],
  );

  const keepPlaying = autoplay || radio !== null;
  const keepRef = useRef(keepPlaying);
  keepRef.current = keepPlaying;
  finishedRef.current = () => {
    const next = nextIndex(queueRef.current, true);
    // The end of the list while more is on its way: the next track starts once it is there.
    if (next === null && keepRef.current && fetching.current) {
      endedWaiting.current = true;
      return;
    }
    goTo(queueRef.current, next);
  };

  // The Chromecast played the track to its end: the next one (the app keeps the queue).
  useEffect(() => {
    if (!castActive || !castStatus) return;
    if (castStatus.playerState === MediaPlayerState.IDLE && castStatus.idleReason === MediaPlayerIdleReason.FINISHED && castTrack.current !== null && castTrackId(castStatus.mediaInfo) === castTrack.current) {
      castTrack.current = null;
      finishedRef.current();
    }
  }, [castActive, castStatus]);
  const castPlaying = castStatus?.playerState === MediaPlayerState.PLAYING || castStatus?.playerState === MediaPlayerState.BUFFERING;
  // To the Chromecast or back: the track that plays continues there, from where it is.
  const castBefore = useRef(castActive);
  useEffect(() => {
    if (castBefore.current === castActive) return;
    castBefore.current = castActive;
    const from = castActive ? time.position : (castPosition ?? 0);
    const wasPlaying = castActive ? playing : castPlaying;
    if (castActive) playerRef.current?.pause();
    const track = queueRef.current.tracks[queueRef.current.index];
    if (track) void load(track, wasPlaying, from);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the music moves
  }, [castActive]);
  // The connection with the TV ended: the music is here again.
  useEffect(() => {
    if (!castClient) setCastOn(false);
  }, [castClient]);

  // Radio, or "keep playing" at the end of a list: more tracks that fit come in before the list runs out.
  const more = useCallback(async () => {
    const q = queueRef.current;
    const track = q.tracks[q.index];
    if (!track || fetching.current) return;
    fetching.current = true;
    try {
      const seed = radioRef.current ?? { kind: 'track' as const, id: track.id };
      const { tracks } = await music.radio(seed, queuedIds(queueRef.current));
      if (!tracks.length) return;
      const state = appendRadio(queueRef.current, tracks);
      setQueue(state);
      queueRef.current = state;
      if (endedWaiting.current) {
        endedWaiting.current = false;
        goTo(state, Math.min(state.index + 1, state.tracks.length - 1));
      }
    } catch {
      // Not now (offline, server busy): tried again at the next track.
    } finally {
      fetching.current = false;
    }
  }, [music, goTo]);
  useEffect(() => {
    if (wantsMore(queue, keepPlaying)) void more();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when another track plays or the queue changes
  }, [queue.index, queue.tracks.length, queue.repeat, keepPlaying]);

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
    setRadio(null);
    endedWaiting.current = false;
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
        setRadio(null);
        endedWaiting.current = false;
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
      startRadio: async (seed) => {
        setProblem(null);
        setLoading(true);
        try {
          const { tracks } = await music.radio(seed);
          const first = tracks.find((t) => t.playable);
          if (!first) {
            setLoading(false);
            setProblem('music.radioEmpty');
            return;
          }
          const state = playListFrom({ ...queueRef.current, shuffle: false, repeat: 'off' }, tracks, first.id);
          endedWaiting.current = false;
          setRadio(seed);
          setQueue(state);
          void load(first);
        } catch (err) {
          setLoading(false);
          setProblem('music.cannotPlay');
          throw err;
        }
      },
      toggleAutoplay: () =>
        setAutoplay((on) => {
          void SecureStore.setItemAsync(AUTOPLAY_KEY, on ? '0' : '1').catch(() => undefined);
          return !on;
        }),
    }),
    [goTo, load, stop, music],
  );

  const castControls = useMemo<MusicControls>(
    () => ({
      ...controls,
      toggle: () => {
        const tv = castRef.current;
        const track = queueRef.current.tracks[queueRef.current.index];
        if (!tv || !track) return;
        if (castTrack.current !== track.id) return void load(track, true, 0);
        void (castStatusRef.current?.playerState === MediaPlayerState.PLAYING ? tv.pause() : tv.play()).catch(() => undefined);
      },
      seek: (seconds) => void castRef.current?.seek({ position: Math.max(0, seconds) }).catch(() => undefined),
      previous: () => {
        if (previousRestarts(castPositionRef.current ?? 0)) return void castRef.current?.seek({ position: 0 }).catch(() => undefined);
        controls.previous();
      },
      stop: () => {
        void castRef.current?.stop().catch(() => undefined);
        castTrack.current = null;
        controls.stop();
      },
    }),
    [controls, load],
  );
  const castStatusRef = useRef(castStatus);
  castStatusRef.current = castStatus;
  const castPositionRef = useRef(castPosition);
  castPositionRef.current = castPosition;
  const localState = useMemo<MusicState>(
    () => ({ queue, current: queue.tracks[queue.index] ?? null, playing: castActive ? castPlaying : playing, loading: castActive ? loading || castStatus?.playerState === MediaPlayerState.BUFFERING : loading, problem, radio, autoplay }),
    [queue, playing, loading, problem, radio, autoplay, castActive, castPlaying, castStatus?.playerState],
  );
  const localTime = useMemo<MusicTime>(() => (castActive ? { position: castPosition ?? time.position, duration: time.duration } : time), [castActive, castPosition, time]);

  // Music on other devices of this profile (and this device as one of them, for the others).
  const remoteOn = signedIn && !!user && user.profile?.maxAge == null;
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const clock = useRef({ serverNow: 0, receivedAt: 0 });
  const link = useRef<RemoteLink | null>(null);
  // A device to ask for its music once this device is in the list (a cast that just started the app).
  const pendingPull = useRef<string | null>(null);
  const pull = useCallback((from: string) => {
    const one = link.current;
    if (!one) {
      pendingPull.current = from;
      return;
    }
    if (from !== one.deviceId) void one.send(from, { type: 'give', to: one.deviceId }).catch(() => undefined);
    setPicked('local');
  }, []);
  const timeRef = useRef(time);
  timeRef.current = time;
  const controlsRef = useRef(controls);
  controlsRef.current = controls;
  const apply = useRef<(command: RemoteCommand) => void>(() => undefined);
  apply.current = (command) => {
    const me = controlsRef.current;
    const p = playerRef.current;
    switch (command.type) {
      case 'toggle':
        return me.toggle();
      case 'play':
        if (!p?.playing) me.toggle();
        return;
      case 'pause':
        return p?.pause();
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
        if (p) p.volume = Math.max(0, Math.min(1, command.volume));
        return;
      case 'enqueue':
        return me.enqueue(command.tracks, command.next);
      case 'give': {
        const take = takeCommand(queueRef.current, timeRef.current.position, !!p?.playing);
        if (!take || !link.current) return;
        void link.current.send(command.to, take).then(() => {
          // Given to a TV with the Vidalune app that was cast to: the cast session is its now.
          castRef.current = null;
          setCastOn(false);
          controlsRef.current.stop();
        }, () => undefined);
        return;
      }
      case 'take': {
        const state = queueFromTake(command);
        const track = state.tracks[state.index];
        setRadio(null);
        endedWaiting.current = false;
        setPicked('local');
        setQueue(state);
        if (track) void load(track, command.playing, command.position);
        return;
      }
    }
  };
  useEffect(() => {
    if (!remoteOn) return;
    let gone = false;
    let one: RemoteLink | null = null;
    void (async () => {
      let id = '';
      try {
        id = (await SecureStore.getItemAsync(DEVICE_KEY)) ?? '';
        if (!id) await SecureStore.setItemAsync(DEVICE_KEY, (id = newDeviceId()));
      } catch {
        id = id || newDeviceId();
      }
      if (gone) return;
      const kind: RemoteKind = TV ? 'tv' : Device.deviceType === Device.DeviceType.TABLET ? 'tablet' : 'phone';
      one = new RemoteLink({
        api,
        id,
        name: (Device.deviceName || Device.modelName || 'Android').slice(0, 60),
        kind,
        // The app's requests give up after 15 s.
        waitSec: 10,
        onView: (view, receivedAt) => {
          clock.current = { serverNow: view.now, receivedAt };
          setDevices(view.devices);
        },
        onCommand: (command) => apply.current(command),
      });
      link.current = one;
      one.start();
      const asked = pendingPull.current;
      pendingPull.current = null;
      if (asked && asked !== id) void one.send(asked, { type: 'give', to: id }).catch(() => undefined);
    })();
    return () => {
      gone = true;
      one?.stop();
      link.current = null;
      setDevices([]);
      setPicked(null);
    };
  }, [remoteOn, api, user?.id]);
  const volume = playerRef.current?.volume ?? null;
  useEffect(() => {
    link.current?.update(remoteState(queue, localState.playing, localTime.position, localTime.duration, volume));
  }, [queue, localState.playing, localTime, volume, devices.length]);
  // A device that is gone is not controlled any more.
  useEffect(() => {
    if (picked && picked !== 'local' && !devices.some((d) => d.id === picked)) setPicked(null);
  }, [devices, picked]);
  const target = controlled(devices, picked, !!localState.current);
  const targetRef = useRef(target);
  targetRef.current = target;
  // The time of a device that plays elsewhere runs on here.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!target?.state?.playing) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [target?.state?.playing]);

  const remoteControls = useMemo<MusicControls>(() => {
    const send = (command: RemoteCommand) => {
      const to = targetRef.current;
      if (to && link.current) void link.current.send(to.id, command).catch(() => setPicked(null));
    };
    const sendList = (list: QueueState) => {
      const take = takeCommand(list, 0, true);
      if (take) send(take);
    };
    return {
      playList: (tracks, startId, shuffle) => sendList(playListFrom({ ...emptyQueue, shuffle: !!shuffle }, tracks, startId)),
      enqueue: (tracks, next) => send({ type: 'enqueue', tracks, next }),
      toggle: () => send({ type: 'toggle' }),
      next: () => send({ type: 'next' }),
      previous: () => send({ type: 'previous' }),
      seek: (seconds) => send({ type: 'seek', position: Math.max(0, seconds) }),
      jumpTo: (position) => {
        for (let i = 0; i < position; i++) send({ type: 'next' });
      },
      removeAt: () => undefined,
      toggleShuffle: () => send({ type: 'shuffle' }),
      cycleRepeat: () => send({ type: 'repeat' }),
      stop: () => send({ type: 'stop' }),
      startRadio: async (seed) => {
        const { tracks } = await music.radio(seed);
        const first = tracks.find((t) => t.playable);
        if (first) sendList(playListFrom(emptyQueue, tracks, first.id));
      },
      toggleAutoplay: controls.toggleAutoplay,
    };
  }, [music, controls.toggleAutoplay]);

  const pickDevice = useCallback(
    (device: RemoteDevice) => {
      const one = link.current;
      if (!one) return;
      const to = targetRef.current;
      switch (tapDevice(device, to, !!queueRef.current.tracks[queueRef.current.index])) {
        case 'local':
          setPicked('local');
          return;
        case 'pull':
          if (to) void one.send(to.id, { type: 'give', to: one.deviceId }).catch(() => undefined);
          setPicked('local');
          return;
        case 'hand':
          if (to) void one.send(to.id, { type: 'give', to: device.id }).catch(() => undefined);
          setPicked(device.id);
          return;
        case 'move': {
          const take = takeCommand(queueRef.current, timeRef.current.position, !!playerRef.current?.playing);
          if (take) void one.send(device.id, take).then(() => controlsRef.current.stop(), () => undefined);
          setPicked(device.id);
          return;
        }
        case 'control':
          setPicked(device.id);
      }
    },
    [],
  );

  const remote = target?.state?.track ? target : null;
  const shown = remote?.state ?? null;
  const state = useMemo<MusicState>(() => {
    if (!shown?.track) return localState;
    const tracks = [shown.track, ...shown.upNext];
    return {
      queue: { tracks, original: tracks, index: 0, shuffle: shown.shuffle, repeat: shown.repeat },
      current: shown.track,
      playing: shown.playing,
      loading: false,
      problem: null,
      radio: null,
      autoplay,
    };
  }, [shown, localState, autoplay]);
  const shownTime = useMemo<MusicTime>(
    () => (shown ? { position: livePosition(shown, clock.current.serverNow, clock.current.receivedAt, Date.now()), duration: shown.duration } : localTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick: the remote's time runs on
    [shown, localTime, tick],
  );
  const toggleCast = useCallback(() => {
    if (castRef.current) {
      void castRef.current.stop().catch(() => undefined);
      castTrack.current = null;
      setCastOn(false);
      return;
    }
    setCastOn(true);
    // No Chromecast connected yet: the list of Chromecasts first.
    if (!castClient) void CastContext.showCastDialog().catch(() => setCastOn(false));
  }, [castClient]);
  const castName = castActive ? (castDevice?.friendlyName ?? 'Chromecast') : null;
  const deviceState = useMemo<MusicDevices>(
    () => ({ devices, remote, pickDevice, cast: { on: castActive, device: castName }, toggleCast, pull }),
    [devices, remote, pickDevice, castActive, castName, toggleCast, pull],
  );

  return (
    <ControlsContext.Provider value={remote ? remoteControls : castActive ? castControls : controls}>
      <DevicesContext.Provider value={deviceState}>
        <StateContext.Provider value={state}>
          <TimeContext.Provider value={shownTime}>{children}</TimeContext.Provider>
        </StateContext.Provider>
      </DevicesContext.Provider>
    </ControlsContext.Provider>
  );
}
