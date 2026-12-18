import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { dialog } from '../lib/dialog';
import type { MusicAlbumCard, MusicArtistCard, MusicGenre, MusicGenreRadio, MusicTrack, RadioSeed } from '../lib/music';
import { genreHref, trackTime } from '../lib/music';
import { GLOW } from '../lib/palette';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { useMusic, useMusicControls, useMusicDevices, useMusicTime } from './MusicPlayer';
import { FocusPressable, FocusRing, Lift } from './ui';

/** The corner of a cover tile, its focus ring and its lift: one radius, so the ring follows the cover exactly. */
const TILE_CORNER = radius.md;

/** An album cover from the server (with the sign-in), or an icon when the album has none. */
export function Cover({ path, size, round, corner = radius.sm }: { path: string | null | undefined; size: number; round?: boolean; corner?: number }) {
  const { api } = useSession();
  const r = round ? size / 2 : corner;
  return (
    <View style={{ width: size, height: size, borderRadius: r, overflow: 'hidden', backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' }}>
      {path ? (
        <Image source={{ uri: api.url(path), headers: api.headers() }} style={{ width: size, height: size, borderRadius: r }} contentFit="cover" transition={150} />
      ) : (
        <Feather name={round ? 'user' : 'disc'} size={Math.round(size * 0.36)} color={colors.muted} />
      )}
    </View>
  );
}

/** An album in a grid or row: cover, title, artist (and year). */
export function AlbumTile({ album, width, onFocus }: { album: MusicAlbumCard; width: number; onFocus?: () => void }) {
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityLabel={`${album.title}, ${album.artist}`}
      onPress={() => router.push(`/music/album/${album.id}` as Href)}
      onFocus={onFocus}
      style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}
    >
      {(focused) => (
        <>
          <Lift focused={focused} radius={TILE_CORNER}>
            <Cover path={album.cover} size={width} corner={TILE_CORNER} />
            <FocusRing focused={focused} radius={TILE_CORNER} />
          </Lift>
          <Text style={{ color: focused ? colors.accent : colors.ink, fontSize: 14, fontWeight: '600', marginTop: 6 }} numberOfLines={1}>{album.title}</Text>
          <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{[album.artist, album.year].filter(Boolean).join(' · ')}</Text>
        </>
      )}
    </FocusPressable>
  );
}

/** A quick pick at the top of Music: a wide tile with the cover and title; tapping opens the album. */
export function QuickPick({ album, width }: { album: MusicAlbumCard; width: number }) {
  const { current, playing } = useMusic();
  const active = current?.albumId === album.id;
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityLabel={`${album.title}, ${album.artist}`}
      onPress={() => router.push(`/music/album/${album.id}` as Href)}
      style={({ pressed }) => ({ width, height: 56, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: pressed ? colors.raised : colors.surface })}
    >
      <Cover path={album.cover} size={56} />
      <Text style={{ flex: 1, color: active ? colors.accent : colors.ink, fontSize: 13, fontWeight: '700' }} numberOfLines={2}>{album.title}</Text>
      {active && playing ? <Feather name="volume-2" size={14} color={colors.accent} style={{ marginRight: 10 }} /> : null}
    </FocusPressable>
  );
}

/** A radio to start from an artist or a genre: the cover with a "Radio" label; tapping plays music like it. */
export function RadioTile({ artist, genre, width, onFocus }: { artist?: MusicArtistCard; genre?: MusicGenreRadio; width: number; onFocus?: () => void }) {
  const { t } = useSession();
  const controls = useMusicControls();
  const seed: RadioSeed | null = genre ? { kind: 'genre', genre: genre.genre } : artist ? { kind: 'artist', id: artist.id } : null;
  if (!seed) return null;
  const name = genre ? genre.name : artist!.name;
  const label = genre ? t('music.radioGenre', { name }) : t('music.radioOf', { name });
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => void controls.startRadio(seed).catch(() => undefined)}
      onFocus={onFocus}
      style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}
    >
      {(focused) => (
      <>
      <Lift focused={focused} radius={TILE_CORNER}>
      <View style={{ borderRadius: TILE_CORNER, overflow: 'hidden', boxShadow: Platform.isTV ? undefined : GLOW.button }}>
        <Cover path={genre ? genre.cover : artist!.cover} size={width} corner={TILE_CORNER} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 8, top: 8, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.button }}>
          <Feather name="radio" size={11} color={colors.buttonInk} />
          <Text style={{ color: colors.buttonInk, fontSize: 11, fontWeight: '700' }}>{t('music.radio')}</Text>
        </View>
        <FocusRing focused={focused} radius={TILE_CORNER} />
      </View>
      </Lift>
      <Text style={{ color: focused ? colors.accent : colors.ink, fontSize: 14, fontWeight: '600', marginTop: 6 }} numberOfLines={1}>{genre ? label : name}</Text>
      </>
      )}
    </FocusPressable>
  );
}

/** A genre: its cover with the name over it; opens the genre's own screen. */
export function GenreTile({ genre, width }: { genre: MusicGenre; width: number }) {
  const { t } = useSession();
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityLabel={genre.name}
      onPress={() => router.push(genreHref(genre.genre) as Href)}
      style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}
    >
      {(focused) => (
      <>
      <Lift focused={focused} radius={TILE_CORNER}>
      <View style={{ borderRadius: TILE_CORNER, overflow: 'hidden' }}>
        <Cover path={genre.cover} size={width} corner={TILE_CORNER} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingTop: 24, paddingBottom: 8, backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }} numberOfLines={1}>{genre.name}</Text>
        </View>
        <FocusRing focused={focused} radius={TILE_CORNER} />
      </View>
      </Lift>
      <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6 }} numberOfLines={1}>{t('music.albumCount', { n: genre.albums })} · {t('music.trackCount', { n: genre.tracks })}</Text>
      </>
      )}
    </FocusPressable>
  );
}

/**
 * A track in a list: its number or cover, title and artist, its length; tapping plays the list from
 * here, the dots offer Play next and Add to queue.
 */
export function TrackRow({ track, list, showCover, number }: { track: MusicTrack; list: MusicTrack[]; showCover?: boolean; number?: number | null }) {
  const { t } = useSession();
  const { current, playing } = useMusic();
  const controls = useMusicControls();
  const active = current?.id === track.id;
  const options = () =>
    dialog.alert(track.title, track.artist, [
      { text: t('music.playNext'), onPress: () => controls.enqueue([track], true) },
      { text: t('music.addToQueue'), onPress: () => controls.enqueue([track], false) },
      { text: t('music.startRadio'), onPress: () => void controls.startRadio({ kind: 'track', id: track.id }).catch(() => undefined) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  return (
    <FocusPressable
      accessibilityRole="button"
      accessibilityLabel={track.playable ? `${track.title}, ${track.artist}` : `${track.title}: ${t('music.unreadable')}`}
      disabled={!track.playable}
      onPress={() => controls.playList(list, track.id)}
      onLongPress={track.playable ? options : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: pressed ? colors.surface : 'transparent', opacity: track.playable ? 1 : 0.45 })}
    >
      {showCover ? (
        <Cover path={track.cover} size={44} />
      ) : (
        <View style={{ width: 28, alignItems: 'center' }}>
          {active ? <Feather name={playing ? 'volume-2' : 'pause'} size={16} color={colors.accent} /> : <Text style={{ color: colors.muted, fontSize: 13 }}>{number ?? track.number ?? ''}</Text>}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: active ? colors.accent : colors.ink, fontSize: 15, fontWeight: active ? '700' : '500' }} numberOfLines={1}>{track.title}</Text>
        <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{showCover ? `${track.artist} · ${track.album}` : track.artist}</Text>
      </View>
      {track.favorite ? <Feather name="heart" size={13} color={colors.accent} /> : null}
      <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] }}>{trackTime(track.durationSec)}</Text>
      {track.playable ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('music.trackOptions', { title: track.title })} hitSlop={10} onPress={options} style={{ paddingLeft: 4 }}>
          <Feather name="more-vertical" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </FocusPressable>
  );
}

/** A round button with an icon (the player's controls). */
export function RoundButton({ icon, label, onPress, size = 40, filled, active, disabled, preferred, focused }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; onPress: () => void; size?: number; filled?: boolean; active?: boolean; disabled?: boolean; preferred?: boolean; focused?: boolean }) {
  // Chosen with the remote on the TV's music player: white and a little larger, as in the film player.
  if (focused !== undefined) {
    return (
      <View accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: focused }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? '#fff' : filled ? colors.button : 'transparent', transform: [{ scale: focused ? 1.1 : 1 }], ...(filled && !focused ? { boxShadow: GLOW.button } : {}) }}>
        <Feather name={icon} size={Math.round(size * 0.45)} color={focused ? colors.bg : filled ? colors.buttonInk : active ? colors.accent : colors.ink} />
      </View>
    );
  }
  return (
    <FocusPressable
      {...(preferred ? { hasTVPreferredFocus: true } : {})}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
        backgroundColor: filled ? (pressed ? colors.raised : colors.button) : pressed ? colors.surface : 'transparent',
        ...(filled ? { boxShadow: GLOW.button } : {}),
      })}
    >
      <Feather name={icon} size={Math.round(size * 0.45)} color={filled ? colors.buttonInk : active ? colors.accent : colors.ink} />
    </FocusPressable>
  );
}

const SLIDE_MS = 340;
/** Height of the bar itself plus the gap above it; the gap below is added to the device's safe area. */
const BAR_SPACE = 76;
const BAR_GAP = 12;

/**
 * While music plays, a bar at the foot of the music screens (not elsewhere in the app): cover, title
 * and artist, play/pause and next, a thin line with how far it is. Tapping it opens the full player.
 */
export function MusicMiniBar() {
  const { t } = useSession();
  const { current, playing, loading, problem } = useMusic();
  const { position, duration } = useMusicTime();
  const controls = useMusicControls();
  const { remote } = useMusicDevices();
  // Stay clear of the gesture or button bar of the phone, with a gap of our own on top of it.
  const bottom = useSafeAreaInsets().bottom + BAR_GAP;
  const [shown, setShown] = useState<MusicTrack | null>(current);
  const slide = useRef(new Animated.Value(current ? 1 : 0)).current;
  useEffect(() => {
    if (current) setShown(current);
    Animated.timing(slide, { toValue: current ? 1 : 0, duration: SLIDE_MS, easing: current ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic), useNativeDriver: false }).start(({ finished }) => {
      if (finished && !current) setShown(null);
    });
    // Only when music starts or stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!current]);
  if (!shown) return null;
  const track = current ?? shown;
  const share = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <Animated.View
      pointerEvents={current ? 'auto' : 'none'}
      style={{ height: slide.interpolate({ inputRange: [0, 1], outputRange: [0, BAR_SPACE + bottom] }), overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: colors.bg, paddingHorizontal: 12, paddingBottom: bottom, opacity: slide }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('music.openPlayer')}: ${track.title}`}
        onPress={() => router.push('/music/player' as Href)}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, height: 64, flexShrink: 0, paddingLeft: 8, paddingRight: 6, borderRadius: radius.md + 2, overflow: 'hidden', backgroundColor: pressed ? colors.raised : colors.surface, borderWidth: 1, borderColor: colors.line, boxShadow: GLOW.button })}
      >
        <Cover path={track.cover} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.ink, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{track.title}</Text>
          <Text style={{ color: problem ? colors.danger : colors.muted, fontSize: 12 }} numberOfLines={1}>{problem ? t(problem) : remote ? t('music.remote.playingOn', { name: remote.name }) : track.artist}</Text>
        </View>
        {loading ? <ActivityIndicator color={colors.accent} style={{ width: 40 }} /> : <RoundButton icon={playing ? 'pause' : 'play'} label={playing ? t('music.pause') : t('music.resume')} onPress={controls.toggle} filled />}
        <RoundButton icon="skip-forward" label={t('music.next')} onPress={controls.next} />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.1)' }}>
          <View style={{ width: `${share * 100}%`, height: 3, backgroundColor: colors.accent }} />
        </View>
      </Pressable>
    </Animated.View>
  );
}
