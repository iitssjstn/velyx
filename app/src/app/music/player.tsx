import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { Cover, RoundButton } from '../../components/Music';
import { DevicesButton, PlayingOn } from '../../components/MusicDevices';
import { useMusic, useMusicControls, useMusicTime } from '../../components/MusicPlayer';
import { SeekBar } from '../../components/SeekBar';
import { TV } from '../../components/screen';
import { TvMusicPlayer } from '../../components/TvMusicPlayer';
import { styles } from '../../components/ui';
import { musicApi, qualityLabel, trackTime } from '../../lib/music';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';

/**
 * The full music player: big cover, title and artist, the timeline, shuffle/previous/play/next/repeat,
 * and the queue ("Up next": tap to jump, the cross takes a track out).
 */
export default function MusicPlayerScreen() {
  return TV ? <TvMusicPlayer /> : <PhoneMusicPlayer />;
}

function PhoneMusicPlayer() {
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const qc = useQueryClient();
  // The heart of the track playing: changed here at once, back when the server says no.
  const [hearts, setHearts] = useState<Record<number, boolean>>({});
  const { queue, current, playing, loading, problem, radio, autoplay } = useMusic();
  const { position, duration } = useMusicTime();
  const controls = useMusicControls();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [scrub, setScrub] = useState<number | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/home' as Href));
  if (!current) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <RoundButton icon="chevron-down" label={t('music.closePlayer')} onPress={close} />
      </View>
    );
  }
  const total = duration || current.durationSec || 0;
  const fav = hearts[current.id] ?? current.favorite;
  const toggleFavorite = () => {
    const id = current.id;
    setHearts((h) => ({ ...h, [id]: !fav }));
    music
      .favorite('track', id, !fav)
      .then(() => qc.invalidateQueries({ queryKey: [serverUrl, 'music'] }))
      .catch(() => setHearts((h) => ({ ...h, [id]: fav })));
  };
  const shown = scrub ?? position;
  const size = Math.min(width - 64, height * 0.42, 420);
  const quality = qualityLabel(current);
  const repeatLabel = queue.repeat === 'off' ? t('music.repeatOff') : queue.repeat === 'all' ? t('music.repeatAll') : t('music.repeatOne');
  const upcoming = queue.tracks.map((track, i) => ({ track, i })).slice(queue.index + 1);
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
      {/* The cover, blurred and dark, behind the whole player. */}
      {current.cover ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={{ uri: api.url(current.cover), headers: api.headers() }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} transition={300} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, opacity: 0.72 }]} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 }}>
        <RoundButton icon="chevron-down" label={t('music.closePlayer')} onPress={close} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {radio && !showQueue ? <Feather name="radio" size={13} color={colors.accent} /> : null}
          <Text style={{ color: radio && !showQueue ? colors.accent : colors.muted, fontSize: 13, fontWeight: '600' }}>{showQueue ? t('music.queue') : radio ? t('music.radio') : t('music.nowPlaying')}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <DevicesButton />
          <RoundButton icon="list" label={t('music.queue')} active={showQueue} onPress={() => setShowQueue((s) => !s)} />
        </View>
      </View>
      {showQueue ? (
        <FlatList
          style={{ flex: 1 }}
          data={upcoming}
          keyExtractor={({ track, i }) => `${i}-${track.id}`}
          ListHeaderComponent={
            <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '700' }}>{t('music.nowPlaying')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Cover path={current.cover} size={44} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{current.title}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{current.artist}</Text>
                </View>
              </View>
              {/* At the end of the list: more music that fits (always on while a radio plays). */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surface }}>
                <Feather name="radio" size={16} color={radio || autoplay ? colors.accent : colors.muted} />
                <Text style={{ flex: 1, color: colors.ink, fontSize: 14 }}>{radio ? t('music.radio') : t('music.keepPlaying')}</Text>
                {radio ? null : (
                  <Switch
                    value={autoplay}
                    onValueChange={controls.toggleAutoplay}
                    accessibilityLabel={autoplay ? t('music.autoplayOn') : t('music.autoplayOff')}
                    trackColor={{ true: colors.button, false: colors.raised }}
                    thumbColor={autoplay ? colors.accent : colors.muted}
                  />
                )}
              </View>
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: 12 }}>{t('music.upNext')}</Text>
              {upcoming.length ? null : <Text style={{ color: colors.faint, fontSize: 13 }}>{radio || autoplay ? t('music.radioForYouHint') : t('music.queueEmpty')}</Text>}
            </View>
          }
          renderItem={({ item: { track, i } }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${track.title}, ${track.artist}`}
              onPress={() => controls.jumpTo(i)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: pressed ? colors.surface : 'transparent' })}
            >
              <Cover path={track.cover} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 15 }} numberOfLines={1}>{track.title}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{track.artist}</Text>
              </View>
              <RoundButton icon="x" size={34} label={t('music.removeFromQueue')} onPress={() => controls.removeAt(i)} />
            </Pressable>
          )}
          ListFooterComponent={
            <View style={{ alignItems: 'center', padding: 16 }}>
              <Pressable accessibilityRole="button" onPress={() => { controls.stop(); close(); }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: pressed ? colors.surface : 'transparent' })}>
                <Feather name="square" size={14} color={colors.ink} />
                <Text style={{ color: colors.ink, fontWeight: '600' }}>{t('music.stop')}</Text>
              </Pressable>
            </View>
          }
        />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <Cover path={current.cover} size={size} />
        </View>
      )}
      <View style={{ paddingHorizontal: 24, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ flex: 1, color: colors.ink, fontSize: 22, fontWeight: '800' }} numberOfLines={1}>{current.title}</Text>
          <RoundButton icon="heart" label={fav ? t('music.unfavorite') : t('music.favorite')} active={fav} onPress={toggleFavorite} />
        </View>
        <Text
          accessibilityRole="link"
          onPress={() => router.push(`/music/artist/${current.artistId}` as Href)}
          style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}
          numberOfLines={1}
        >
          {current.artist}
        </Text>
        <Text onPress={() => router.push(`/music/album/${current.albumId}` as Href)} style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>
          {[current.album, quality].filter(Boolean).join(' · ')}
        </Text>
        <PlayingOn />
        {problem ? <Text style={{ color: colors.danger, fontSize: 13 }}>{t(problem)}</Text> : null}
        <View style={{ marginTop: 8 }}>
          <SeekBar position={shown} duration={total} onScrub={setScrub} onSeek={controls.seek} label={t('music.nowPlaying')} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] }}>{trackTime(shown)}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] }}>{trackTime(total)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <RoundButton icon="shuffle" label={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} active={queue.shuffle} onPress={controls.toggleShuffle} />
          <RoundButton icon="skip-back" size={52} label={t('music.previous')} onPress={controls.previous} />
          {loading ? (
            <View style={{ width: 68, height: 68, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={colors.accent} size="large" />
            </View>
          ) : (
            <RoundButton icon={playing ? 'pause' : 'play'} size={68} filled label={playing ? t('music.pause') : t('music.resume')} onPress={controls.toggle} />
          )}
          <RoundButton icon="skip-forward" size={52} label={t('music.next')} onPress={controls.next} />
          {/* Repeat: off, the queue, or this track (a small "1" on the icon). */}
          <View>
            <RoundButton icon="repeat" label={repeatLabel} active={queue.repeat !== 'off'} onPress={controls.cycleRepeat} />
            {queue.repeat === 'one' ? (
              <View pointerEvents="none" style={{ position: 'absolute', right: 2, top: 2, minWidth: 14, height: 14, borderRadius: 7, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: colors.bg, fontSize: 9, fontWeight: '800' }}>1</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}
