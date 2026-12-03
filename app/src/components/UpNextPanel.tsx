import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { Artwork } from './media';
import { useSession } from '../lib/session';
import { episodeCode, formatRuntime, imagePath } from '../lib/format';
import { colors, radius } from '../lib/theme';
import { countdownFill, nextMinutes, upNextButtons, type NextEpisodeInfo } from '../lib/upNext';

/**
 * Behind the small picture at the end of an episode: the next episode's picture (or the show's),
 * softened and darkened, so the card and the picture stand out.
 */
export function UpNextBackdrop({ path }: { path: string | null | undefined }) {
  const { api } = useSession();
  const p = imagePath(path, 'w780');
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg }}>
      {p && <Image source={{ uri: api.url(p), headers: api.headers() }} style={{ width: '100%', height: '100%' }} contentFit="cover" blurRadius={3} transition={500} />}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' }} />
    </View>
  );
}

/**
 * The card at the bottom right (as on the website): the next episode's picture, what it is and how
 * long, and the buttons. On a TV the remote moves between the buttons (`focus`); on a phone they are
 * tapped. *Next episode* fills up while the countdown runs.
 */
export function UpNextPanel({ next, countdown, countdownTotal, ended, tv, focus, compact, insets, onPlay, onStay, onEpisodes }: {
  next: NextEpisodeInfo;
  /** Seconds until it starts on its own; null when it does not. */
  countdown: number | null;
  countdownTotal: number;
  ended: boolean;
  tv: boolean;
  /** TV: the button with the focus, counted in `upNextButtons`. */
  focus?: number;
  /** A low screen (a phone on its side): no picture on the card. */
  compact: boolean;
  insets: { right: number; bottom: number };
  onPlay: () => void;
  onStay: () => void;
  /** Leave the player for the show's episodes. */
  onEpisodes?: () => void;
}) {
  const { t } = useSession();
  const title = next.title ?? episodeCode(next.seasonNumber, next.episodeNumber);
  const length = formatRuntime(nextMinutes(next));
  const fill = countdownFill(countdown, countdownTotal);
  const buttons = upNextButtons(ended, Boolean(onEpisodes));
  const focused = tv && focus !== undefined ? buttons[Math.min(focus, buttons.length - 1)] : null;
  const size = tv ? { width: 460, right: 56, bottom: 40, small: 15, title: 24, body: 16, button: 58 } : { width: 340, right: 20, bottom: 16, small: 12, title: 17, body: 13, button: 46 };
  return (
    <View accessibilityViewIsModal={!tv} style={{ position: 'absolute', right: size.right + insets.right, bottom: size.bottom + insets.bottom, width: size.width, maxWidth: '52%', gap: tv ? 14 : 10 }}>
      <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
        {!compact && (
          <Pressable disabled={tv} onPress={onPlay} accessibilityRole="button" accessibilityLabel={title}>
            <Artwork path={next.stillPath} size="w780" style={{ width: '100%', aspectRatio: 16 / 9 }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: tv ? 64 : 52, height: tv ? 64 : 52, borderRadius: 999, borderWidth: 2, borderColor: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
                <Feather name="play" size={tv ? 28 : 22} color="#fff" style={{ marginLeft: 3 }} />
              </View>
            </View>
          </Pressable>
        )}
        <View style={{ padding: tv ? 18 : 12, gap: 3 }}>
          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: size.small }} numberOfLines={1}>
            {[t('player.next'), episodeCode(next.seasonNumber, next.episodeNumber), length].filter(Boolean).join(' · ')}
          </Text>
          <Text style={{ color: '#fff', fontSize: size.title, fontWeight: '700' }} numberOfLines={1}>{title}</Text>
          {next.overview ? <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: size.body, lineHeight: size.body * 1.35 }} numberOfLines={compact ? 2 : 3}>{next.overview}</Text> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: tv ? 14 : 10 }}>
        <Pressable
          disabled={tv}
          onPress={onPlay}
          accessibilityRole="button"
          accessibilityLabel={countdown !== null ? t('player.playIn', { n: Math.max(0, countdown) }) : t('player.next')}
          style={{ flex: 1, height: size.button, borderRadius: radius.md, overflow: 'hidden', backgroundColor: countdown !== null ? '#b3b3b3' : '#fff', justifyContent: 'center', ...(focused === 'next' ? { transform: [{ scale: 1.05 }], boxShadow: `0 0 0 3px ${colors.accent}` } : null) }}
        >
          {countdown !== null && <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${fill * 100}%`, backgroundColor: '#fff' }} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Feather name="play" size={tv ? 22 : 18} color="#000" />
            <Text style={{ color: '#000', fontSize: tv ? 20 : 16, fontWeight: '700' }} numberOfLines={1}>
              {countdown !== null ? t('player.playIn', { n: Math.max(0, countdown) }) : t('player.next')}
            </Text>
          </View>
        </Pressable>
        {!ended && (
          <Pressable
            disabled={tv}
            onPress={onStay}
            accessibilityRole="button"
            accessibilityLabel={t('player.watchCredits')}
            style={{ height: size.button, paddingHorizontal: tv ? 22 : 14, borderRadius: radius.md, backgroundColor: '#5a5a5a', justifyContent: 'center', ...(focused === 'stay' ? { transform: [{ scale: 1.05 }], boxShadow: '0 0 0 3px #fff' } : null) }}
          >
            <Text style={{ color: '#fff', fontSize: tv ? 20 : 15, fontWeight: '600' }} numberOfLines={1}>{t('player.watchCredits')}</Text>
          </Pressable>
        )}
        {onEpisodes && (
          <Pressable
            disabled={tv}
            onPress={onEpisodes}
            accessibilityRole="button"
            accessibilityLabel={t('search.episodes')}
            style={{ width: size.button, height: size.button, borderRadius: radius.md, backgroundColor: '#5a5a5a', alignItems: 'center', justifyContent: 'center', ...(focused === 'episodes' ? { transform: [{ scale: 1.05 }], boxShadow: '0 0 0 3px #fff' } : null) }}
          >
            <Feather name="list" size={tv ? 24 : 20} color="#fff" />
          </Pressable>
        )}
      </View>
    </View>
  );
}
