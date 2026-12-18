import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCastSdk } from './cast';
import { musicApi, type MusicTrack } from './music';
import { castMusicMedia, castTrackId } from './musicCastMedia';

/**
 * Music on a Chromecast from the website: the page keeps the queue and gives the TV one track at a
 * time (Vidalune's cast player shows the cover, title and artist). When a track ends on the TV, the
 * page sends the next one.
 */

export interface MusicCastState {
  /** This browser can cast (Chrome). */
  supported: boolean;
  /** Connected to a Chromecast. */
  connected: boolean;
  device: string | null;
  playing: boolean;
  loading: boolean;
  time: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function useMusicCast(onEnded: () => void) {
  const [state, setState] = useState<MusicCastState>({ supported: false, connected: false, device: null, playing: false, loading: false, time: 0 });
  const framework = useRef<any>(null);
  const player = useRef<any>(null);
  const controller = useRef<any>(null);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  // The track this page gave the TV last: only its end sends the next one.
  const loadedTrack = useRef<number | null>(null);
  const loads = useRef(0);

  useEffect(() => {
    let alive = true;
    let cleanup: (() => void) | undefined;
    void loadCastSdk().then((f) => {
      if (!alive || !f) return;
      framework.current = f;
      const context = f.CastContext.getInstance();
      player.current = new f.RemotePlayer();
      controller.current = new f.RemotePlayerController(player.current);
      const p = player.current;
      const c = controller.current;
      const read = () =>
        setState((st) => ({
          ...st,
          supported: true,
          connected: Boolean(p.isConnected),
          device: context.getCurrentSession()?.getCastDevice?.()?.friendlyName ?? null,
          playing: Boolean(p.isMediaLoaded) && !p.isPaused,
          loading: p.playerState === 'BUFFERING',
          time: Number(p.currentTime) || 0,
        }));
      const onState = () => {
        read();
        // The TV played the track to its end: the next one (sent by the page that keeps the queue).
        const media = context.getCurrentSession()?.getMediaSession?.();
        if (p.playerState === 'IDLE' && media?.idleReason === 'FINISHED' && loadedTrack.current !== null && castTrackId(media?.media) === loadedTrack.current) {
          loadedTrack.current = null;
          ended.current();
        }
      };
      const events = f.RemotePlayerEventType;
      const types = [events.IS_CONNECTED_CHANGED, events.CURRENT_TIME_CHANGED, events.IS_PAUSED_CHANGED, events.IS_MEDIA_LOADED_CHANGED];
      for (const type of types) c.addEventListener(type, read);
      c.addEventListener(events.PLAYER_STATE_CHANGED, onState);
      read();
      cleanup = () => {
        for (const type of types) c.removeEventListener(type, read);
        c.removeEventListener(events.PLAYER_STATE_CHANGED, onState);
      };
    });
    return () => {
      alive = false;
      cleanup?.();
    };
  }, []);

  /** Picks a Chromecast (Chrome's own list); true once connected. */
  const connect = useCallback(async () => {
    const f = framework.current;
    if (!f) return false;
    const context = f.CastContext.getInstance();
    if (context.getCurrentSession()) return true;
    try {
      await context.requestSession();
      return Boolean(context.getCurrentSession());
    } catch {
      return false;
    }
  }, []);

  /** Gives the TV a track (from `startAt`, playing or paused). Throws 'direct' without a reachable address. */
  const load = useCallback(async (track: MusicTrack, startAt: number, autoplay: boolean, next: MusicTrack | null, device: string | null) => {
    const f = framework.current;
    const w = window as unknown as { chrome?: any };
    const session = f?.CastContext.getInstance().getCurrentSession();
    if (!session || !w.chrome?.cast) return;
    const id = ++loads.current;
    setState((st) => ({ ...st, loading: true, time: startAt }));
    const info = await musicApi.playback(track.id);
    if (id !== loads.current) return;
    const media = castMusicMedia(track, info, next, device);
    if (!media) throw new Error('direct');
    const m = w.chrome.cast.media;
    const mediaInfo = new m.MediaInfo(media.contentId, media.contentType);
    mediaInfo.streamType = m.StreamType.BUFFERED;
    if (media.duration) mediaInfo.duration = media.duration;
    const metadata = new m.MusicTrackMediaMetadata();
    metadata.title = media.title;
    metadata.artist = media.artist;
    metadata.albumName = media.album;
    if (media.cover) metadata.images = [new w.chrome.cast.Image(media.cover)];
    mediaInfo.metadata = metadata;
    mediaInfo.customData = media.customData;
    const request = new m.LoadRequest(mediaInfo);
    request.autoplay = autoplay;
    request.currentTime = startAt;
    loadedTrack.current = track.id;
    await session.loadMedia(request);
  }, []);

  const toggle = useCallback(() => controller.current?.playOrPause(), []);
  const pause = useCallback(() => {
    if (player.current && !player.current.isPaused) controller.current?.playOrPause();
  }, []);
  const seek = useCallback((seconds: number) => {
    if (!player.current) return;
    player.current.currentTime = Math.max(0, seconds);
    controller.current?.seek();
    setState((st) => ({ ...st, time: Math.max(0, seconds) }));
  }, []);
  /** Stops the music on the TV (the connection stays for the next title). */
  const stop = useCallback(() => {
    loadedTrack.current = null;
    loads.current++;
    controller.current?.stop();
  }, []);
  /** Ends the connection with the TV. */
  const disconnect = useCallback(() => {
    loadedTrack.current = null;
    framework.current?.CastContext.getInstance().endCurrentSession(true);
  }, []);

  return { state, connect, load, toggle, pause, seek, stop, disconnect };
}
