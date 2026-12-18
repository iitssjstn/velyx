import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, BackHandler, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { RemoteKeys } from '../../modules/vidalune-tv';
import { trackTime } from '../lib/music';
import { MUSIC_ROW_MS, initialMusicTvState, musicButtons, pressMusicKey, type MusicButton } from '../lib/tvMusicRemote';
import { remoteKey, visibleLines, type RemoteKey } from '../lib/tvRemote';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { GLOW } from '../lib/palette';
import { Logo } from './Logo';
import { Cover, RoundButton } from './Music';
import { DevicesButton, PlayingOn } from './MusicDevices';
import { useMusic, useMusicControls, useMusicDevices, useMusicTime } from './MusicPlayer';

/** How many tracks of the queue show at once in place of the cover. */
const QUEUE_ROWS = 5;

/**
 * "Now playing" on a TV: the cover large on the left with a soft glow, on the right the title, artist
 * and album, the timeline, and the controls on one row. The remote works as in the film player
 * (lib/tvMusicRemote.ts): OK plays/pauses and ←/→ jump, ↑/↓ choose in the row of buttons, the queue
 * opens in place of the cover; Back closes what is open and then the screen (the music plays on).
 */
export function TvMusicPlayer() {
  const { api, t } = useSession();
  const { queue, current, playing, loading, problem, radio } = useMusic();
  const { position, duration } = useMusicTime();
  const controls = useMusicControls();
  const [tv, setTv] = useState(initialMusicTvState);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [poked, setPoked] = useState(0);
  const showQueue = tv.open === 'queue';
  // Music cast to this TV from a phone or browser: that device hands its queue over.
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { pull, devices } = useMusicDevices();
  useEffect(() => {
    if (from && /^[A-Za-z0-9_-]{8,64}$/.test(from)) pull(from);
  }, [from, pull]);
  const buttons = musicButtons({ devices: devices.length > 0 });
  const queueLength = Math.max(0, queue.tracks.length - queue.index - 1);
  // The row of buttons goes away by itself after a while without a key, as in the film player.
  useEffect(() => {
    if (tv.open !== 'bar') return;
    const timer = setTimeout(() => setTv((s) => (s.open === 'bar' ? { ...s, open: 'none' } : s)), MUSIC_ROW_MS);
    return () => clearTimeout(timer);
  }, [tv.open, poked]);
  const onRemote = useRef<(key: RemoteKey) => boolean>(() => false);
  onRemote.current = (key) => {
    const r = pressMusicKey(tv, key, { buttons, queueLength });
    setTv(r.state);
    if (!r.handled) return false;
    setPoked((n) => n + 1);
    const a = r.action;
    if (a?.type === 'toggle') controls.toggle();
    else if (a?.type === 'seek') {
      positionRef.current = Math.max(0, positionRef.current + a.by);
      controls.seek(positionRef.current);
    }
    else if (a?.type === 'next') controls.next();
    else if (a?.type === 'previous') controls.previous();
    else if (a?.type === 'shuffle') controls.toggleShuffle();
    else if (a?.type === 'repeat') controls.cycleRepeat();
    else if (a?.type === 'devices') setDevicesOpen(true);
    else if (a?.type === 'jump') controls.jumpTo(queue.index + 1 + a.index);
    return true;
  };
  // Several quick jumps add up before the player has moved: count from where the last one went.
  const positionRef = useRef(position);
  useEffect(() => {
    positionRef.current = position;
  }, [position]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => onRemote.current('back'));
    return () => sub.remove();
  }, []);
  if (!current) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.muted, fontSize: 18 }}>{t('music.queueEmpty')}</Text>
      </View>
    );
  }
  const total = duration || current.durationSec || 0;
  const share = total > 0 ? Math.min(1, position / total) : 0;
  const next = queue.tracks[queue.index + 1];
  const upcoming = queue.tracks.map((track, i) => ({ track, i })).slice(queue.index + 1);
  const chosen = (button: MusicButton) => tv.open === 'bar' && buttons[tv.focus] === button;
  const repeatLabel = queue.repeat === 'off' ? t('music.repeatOff') : queue.repeat === 'all' ? t('music.repeatAll') : t('music.repeatOne');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <RemoteKeys style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }} onKey={(e) => {
        // A held key repeats quickly: every third repeat counts, as in the film player.
        if (e.nativeEvent.repeat % 3 !== 0) return;
        const key = remoteKey(e.nativeEvent.keyCode);
        if (key) onRemote.current(key);
      }} />
      {current.cover ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={{ uri: api.url(current.cover), headers: api.headers() }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={60} transition={400} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, opacity: 0.78 }]} />
        </View>
      ) : null}
      <View style={{ paddingHorizontal: 48, paddingTop: 24 }}>
        <Logo small />
      </View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 64, gap: 48 }}>
        <View style={{ width: 300, height: 300, justifyContent: 'center' }}>
          {showQueue ? (
            upcoming.length ? (
              <View style={{ gap: 4 }}>
                {visibleLines(upcoming.map(({ track }) => track.title), tv.item, QUEUE_ROWS).map(({ index, more }, n, shown) => {
                  const { track } = upcoming[index]!;
                  const focused = index === tv.item;
                  return (
                    <View key={`${index}-${track.id}`} accessibilityRole="button" accessibilityLabel={`${track.title}, ${track.artist}`} accessibilityState={{ selected: focused }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6, borderRadius: radius.sm, backgroundColor: focused ? '#fff' : 'transparent', opacity: (n === 0 && more.above) || (n === shown.length - 1 && more.below) ? 0.5 : 1 }}>
                      <Cover path={track.cover} size={40} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ color: focused ? colors.bg : colors.ink, fontSize: 14, fontWeight: '600' }} numberOfLines={1}>{track.title}</Text>
                        <Text style={{ color: focused ? colors.bg : colors.muted, fontSize: 12 }} numberOfLines={1}>{track.artist}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={{ color: colors.muted, fontSize: 15 }}>{t('music.queueEmpty')}</Text>
            )
          ) : (
            <View style={{ borderRadius: radius.md, boxShadow: GLOW.focus }}>
              <Cover path={current.cover} size={300} />
            </View>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {radio ? <Feather name="radio" size={14} color={colors.accent} /> : null}
            <Text style={{ color: radio ? colors.accent : colors.muted, fontSize: 14, fontWeight: '600', letterSpacing: 2, textTransform: 'uppercase' }}>{radio ? t('music.radio') : t('music.nowPlaying')}</Text>
          </View>
          <Text style={{ color: colors.ink, fontSize: 44, fontWeight: '800' }} numberOfLines={2}>{current.title}</Text>
          <Text style={{ color: colors.muted, fontSize: 20 }} numberOfLines={1}>{`${current.artist} · ${current.album}`}</Text>
          <PlayingOn />
          {problem ? <Text style={{ color: colors.danger, fontSize: 15 }}>{t(problem)}</Text> : null}
          <View style={{ marginTop: 16, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)' }}>
            <View style={{ width: `${share * 100}%`, height: 4, borderRadius: 2, backgroundColor: colors.accent }} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>{trackTime(position)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>{trackTime(total)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 }}>
            <RoundButton icon="shuffle" size={44} label={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} active={queue.shuffle} focused={chosen('shuffle')} onPress={controls.toggleShuffle} />
            <RoundButton icon="skip-back" size={48} label={t('music.previous')} focused={chosen('previous')} onPress={controls.previous} />
            {loading ? (
              <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color={colors.accent} size="large" />
              </View>
            ) : (
              <RoundButton icon={playing ? 'pause' : 'play'} size={72} filled focused={chosen('play')} label={playing ? t('music.pause') : t('music.resume')} onPress={controls.toggle} />
            )}
            <RoundButton icon="skip-forward" size={48} label={t('music.next')} focused={chosen('next')} onPress={controls.next} />
            <RoundButton icon="repeat" size={44} label={repeatLabel} active={queue.repeat !== 'off'} focused={chosen('repeat')} onPress={controls.cycleRepeat} />
            <View
              accessibilityRole="button"
              accessibilityState={{ selected: showQueue }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: chosen('queue') ? '#fff' : showQueue ? colors.accent : colors.line, backgroundColor: chosen('queue') ? '#fff' : 'transparent', transform: [{ scale: chosen('queue') ? 1.1 : 1 }] }}
            >
              <Feather name="list" size={16} color={chosen('queue') ? colors.bg : showQueue ? colors.accent : colors.ink} />
              <Text style={{ color: chosen('queue') ? colors.bg : showQueue ? colors.accent : colors.ink, fontSize: 15, fontWeight: '600' }}>{t('music.queue')}</Text>
            </View>
            {buttons.includes('devices') ? <DevicesButton open={devicesOpen} onOpenChange={setDevicesOpen} focused={chosen('devices')} /> : null}
          </View>
          {next ? <Text style={{ color: colors.muted, fontSize: 14, marginTop: 14 }} numberOfLines={1}>{t('music.nextLine', { title: next.title, artist: next.artist })}</Text> : null}
        </View>
      </View>
    </View>
  );
}
