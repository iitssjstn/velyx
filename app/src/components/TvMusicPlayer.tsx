import { useEffect, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { trackTime } from '../lib/music';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { GLOW } from '../lib/palette';
import { Logo } from './Logo';
import { Cover, RoundButton } from './Music';
import { DevicesButton, PlayingOn } from './MusicDevices';
import { useMusic, useMusicControls, useMusicDevices, useMusicTime } from './MusicPlayer';
import { FocusPressable } from './ui';

/**
 * "Now playing" on a TV: the cover large on the left with a soft glow, on the right the title, artist
 * and album, the timeline, and the controls on one row (the arrows move along it, OK presses). The
 * queue opens in place of the cover; Back closes the screen and the music plays on.
 */
export function TvMusicPlayer() {
  const { api, t } = useSession();
  const { queue, current, playing, loading, problem, radio } = useMusic();
  const { position, duration } = useMusicTime();
  const controls = useMusicControls();
  const [showQueue, setShowQueue] = useState(false);
  // Music cast to this TV from a phone or browser: that device hands its queue over.
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { pull } = useMusicDevices();
  useEffect(() => {
    if (from && /^[A-Za-z0-9_-]{8,64}$/.test(from)) pull(from);
  }, [from, pull]);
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
  const upcoming = queue.tracks.map((track, i) => ({ track, i })).slice(queue.index + 1, queue.index + 41);
  const repeatLabel = queue.repeat === 'off' ? t('music.repeatOff') : queue.repeat === 'all' ? t('music.repeatAll') : t('music.repeatOne');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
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
            <FlatList
              data={upcoming}
              keyExtractor={({ track, i }) => `${i}-${track.id}`}
              ListEmptyComponent={<Text style={{ color: colors.muted, fontSize: 15 }}>{t('music.queueEmpty')}</Text>}
              renderItem={({ item, index }) => (
                <FocusPressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.track.title}, ${item.track.artist}`}
                  hasTVPreferredFocus={index === 0}
                  onPress={() => controls.jumpTo(item.i)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6, borderRadius: radius.sm }}
                >
                  <Cover path={item.track.cover} size={40} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.ink, fontSize: 14, fontWeight: '600' }} numberOfLines={1}>{item.track.title}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{item.track.artist}</Text>
                  </View>
                </FocusPressable>
              )}
            />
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
            <RoundButton icon="shuffle" size={44} label={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} active={queue.shuffle} onPress={controls.toggleShuffle} />
            <RoundButton icon="skip-back" size={48} label={t('music.previous')} onPress={controls.previous} />
            {loading ? (
              <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color={colors.accent} size="large" />
              </View>
            ) : (
              <RoundButton icon={playing ? 'pause' : 'play'} size={72} filled preferred label={playing ? t('music.pause') : t('music.resume')} onPress={controls.toggle} />
            )}
            <RoundButton icon="skip-forward" size={48} label={t('music.next')} onPress={controls.next} />
            <RoundButton icon="repeat" size={44} label={repeatLabel} active={queue.repeat !== 'off'} onPress={controls.cycleRepeat} />
            <FocusPressable
              accessibilityRole="button"
              accessibilityState={{ selected: showQueue }}
              onPress={() => setShowQueue((s) => !s)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: showQueue ? colors.accent : colors.line }}
            >
              <Feather name="list" size={16} color={showQueue ? colors.accent : colors.ink} />
              <Text style={{ color: showQueue ? colors.accent : colors.ink, fontSize: 15, fontWeight: '600' }}>{t('music.queue')}</Text>
            </FocusPressable>
            <DevicesButton />
          </View>
          {next ? <Text style={{ color: colors.muted, fontSize: 14, marginTop: 14 }} numberOfLines={1}>{t('music.nextLine', { title: next.title, artist: next.artist })}</Text> : null}
        </View>
      </View>
    </View>
  );
}
