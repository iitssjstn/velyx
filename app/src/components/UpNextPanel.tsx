import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { Artwork } from './media';
import { useSession } from '../lib/session';
import { episodeCode, formatRuntime, imagePath } from '../lib/format';
import { colors, radius } from '../lib/theme';
import { countdownFill, countdownGlide, countdownJumped, glideAt, movieEndButtons, nextMinutes, upNextButtons, type NextEpisodeInfo } from '../lib/upNext';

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
export function UpNextPanel({ next, countdown, countdownTotal, running, ended, tv, focus, compact, insets, onPlay, onStay, onEpisodes }: {
  next: NextEpisodeInfo;
  /** Seconds until it starts on its own; null when it does not. */
  countdown: number | null;
  countdownTotal: number;
  /** Whether the countdown runs now (playing, or at the end); paused, the fill waits. */
  running: boolean;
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
  // The fill runs on the native thread in one glide over the seconds that are left (`countdownGlide`),
  // not one step per tick: the timer ticks a little later than each second, so per-tick steps stopped
  // for a moment every second. Paused, the fill stops where it is and goes on from there; only when
  // the countdown jumps (starts over, another number) does it start again from the countdown.
  const fill = useRef(new Animated.Value(countdownFill(countdown, countdownTotal))).current;
  const glide = useRef<{ anim: Animated.CompositeAnimation; from: number; duration: number; at: number } | null>(null);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const now = Date.now();
    const at = glide.current ? glideAt(glide.current.from, glide.current.duration, now - glide.current.at) : shown.current;
    if (countdown === null) {
      glide.current?.anim.stop();
      glide.current = null;
      shown.current = null;
      fill.setValue(0);
      return;
    }
    if (!running) {
      glide.current?.anim.stop();
      glide.current = null;
      if (at !== null) {
        shown.current = at;
        fill.setValue(at);
      }
      return;
    }
    if (glide.current && !countdownJumped(countdown, glide.current.duration - (now - glide.current.at))) return;
    glide.current?.anim.stop();
    // Going on after a pause: from where it stopped, unless the countdown moved meanwhile.
    const timerAt = countdownFill(countdown, countdownTotal);
    const step = 1 / Math.max(1, countdownTotal);
    const resume = !glide.current && at !== null && at > timerAt - step / 2 && at < timerAt + 2.5 * step;
    const from = resume && at !== null ? at : timerAt;
    const { toValue, duration } = countdownGlide(countdown);
    fill.setValue(from);
    const anim = Animated.timing(fill, { toValue, duration, easing: Easing.linear, useNativeDriver: true });
    glide.current = { anim, from, duration, at: now };
    shown.current = null;
    anim.start();
  }, [countdown, countdownTotal, running, fill]);
  useEffect(() => () => glide.current?.anim.stop(), []);
  const buttons = upNextButtons(ended, Boolean(onEpisodes));
  const focused = tv && focus !== undefined ? buttons[Math.min(focus, buttons.length - 1)] : null;
  // TV: a compact card (the still small next to the text) so the credits keep the room; a phone keeps the big still.
  const size = tv ? { width: 400, right: 40, bottom: 36, small: 12, title: 18, body: 12.5, button: 44, text: 16, icon: 18 } : { width: 340, right: 20, bottom: 16, small: 12, title: 17, body: 13, button: 46, text: 16, icon: 18 };
  const playMark = (d: number, icon: number) => (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: d, height: d, borderRadius: 999, borderWidth: 2, borderColor: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
        <Feather name="play" size={icon} color="#fff" style={{ marginLeft: 2 }} />
      </View>
    </View>
  );
  const text = (
    <View style={{ flex: tv ? 1 : undefined, minWidth: 0, padding: tv ? 0 : 12, gap: tv ? 1 : 3 }}>
      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: size.small }} numberOfLines={1}>
        {[t('player.next'), episodeCode(next.seasonNumber, next.episodeNumber), length].filter(Boolean).join(' · ')}
      </Text>
      <Text style={{ color: '#fff', fontSize: size.title, fontWeight: '700' }} numberOfLines={1}>{title}</Text>
      {next.overview ? <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: size.body, lineHeight: Math.round(size.body * 1.3) }} numberOfLines={tv || compact ? 2 : 3}>{next.overview}</Text> : null}
    </View>
  );
  return (
    <View accessibilityViewIsModal={!tv} style={{ position: 'absolute', right: size.right + insets.right, bottom: size.bottom + insets.bottom, width: size.width, maxWidth: tv ? '46%' : '52%', gap: 10 }}>
      {tv ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <View style={{ width: 150, aspectRatio: 16 / 9, borderRadius: radius.sm, overflow: 'hidden' }}>
            <Artwork path={next.stillPath} size="w342" style={{ width: '100%', height: '100%' }} />
            {playMark(34, 15)}
          </View>
          {text}
        </View>
      ) : (
        <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          {!compact && (
            <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={title}>
              <Artwork path={next.stillPath} size="w780" style={{ width: '100%', aspectRatio: 16 / 9 }} />
              {playMark(52, 22)}
            </Pressable>
          )}
          {text}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          disabled={tv}
          onPress={onPlay}
          accessibilityRole="button"
          accessibilityLabel={countdown !== null ? t('player.playIn', { n: Math.max(0, countdown) }) : t('player.next')}
          style={{ flex: 1, height: size.button, borderRadius: radius.md, overflow: 'hidden', backgroundColor: countdown !== null ? '#b3b3b3' : '#fff', justifyContent: 'center', ...(focused === 'next' ? { transform: [{ scale: 1.05 }], boxShadow: `0 0 0 3px ${colors.accent}` } : null) }}
        >
          {countdown !== null && <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: '#fff', transformOrigin: 'left', transform: [{ scaleX: fill }] }} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Feather name="play" size={size.icon} color="#000" />
            <Text style={{ color: '#000', fontSize: size.text, fontWeight: '700' }} numberOfLines={1}>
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
            style={{ height: size.button, paddingHorizontal: tv ? 16 : 14, borderRadius: radius.md, backgroundColor: '#5a5a5a', justifyContent: 'center', ...(focused === 'stay' ? { transform: [{ scale: 1.05 }], boxShadow: '0 0 0 3px #fff' } : null) }}
          >
            <Text style={{ color: '#fff', fontSize: tv ? size.text : 15, fontWeight: '600' }} numberOfLines={1}>{t('player.watchCredits')}</Text>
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
            <Feather name="list" size={20} color="#fff" />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** The movie suggested at the end of a movie (`/api/movies/:id/suggestion`). */
export interface MovieSuggestion {
  id: number;
  title: string;
  year: number | null;
  runtime: number | null;
  overview: string | null;
  backdropPath: string | null;
  posterPath: string | null;
}

/**
 * The card at the end of a movie (as on the website): "Watch this too" with a movie to watch next,
 * *Play* (never on its own: it is another movie than the one chosen), *Watch credits* and ✕ (back
 * to the movie's page). Without a suggestion only the buttons. Same size and place as the card of
 * the next episode.
 */
export function MovieEndPanel({ suggestion, tv, focus, compact, insets, onPlay, onStay, onLeave }: {
  suggestion: MovieSuggestion | null;
  tv: boolean;
  focus?: number;
  compact: boolean;
  insets: { right: number; bottom: number };
  onPlay: () => void;
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t } = useSession();
  const buttons = movieEndButtons(Boolean(suggestion));
  const focused = tv && focus !== undefined ? buttons[Math.min(focus, buttons.length - 1)] : null;
  const size = tv ? { width: 400, right: 40, bottom: 36, small: 12, title: 18, body: 12.5, button: 44, text: 16, icon: 18 } : { width: 340, right: 20, bottom: 16, small: 12, title: 17, body: 13, button: 46, text: 16, icon: 18 };
  const picture = suggestion ? (suggestion.backdropPath ?? suggestion.posterPath) : null;
  const ring = (on: boolean, color = '#fff') => (on ? { transform: [{ scale: 1.05 }], boxShadow: `0 0 0 3px ${color}` } : null);
  const text = suggestion && (
    <View style={{ flex: tv ? 1 : undefined, minWidth: 0, padding: tv ? 0 : 12, gap: tv ? 1 : 3 }}>
      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: size.small }} numberOfLines={1}>
        {[t('player.watchThisToo'), suggestion.year ? String(suggestion.year) : null, formatRuntime(suggestion.runtime)].filter(Boolean).join(' · ')}
      </Text>
      <Text style={{ color: '#fff', fontSize: size.title, fontWeight: '700' }} numberOfLines={1}>{suggestion.title}</Text>
      {suggestion.overview ? <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: size.body, lineHeight: Math.round(size.body * 1.3) }} numberOfLines={tv || compact ? 2 : 3}>{suggestion.overview}</Text> : null}
    </View>
  );
  return (
    <View accessibilityViewIsModal={!tv} style={{ position: 'absolute', right: size.right + insets.right, bottom: size.bottom + insets.bottom, width: size.width, maxWidth: tv ? '46%' : '52%', gap: 10 }}>
      {suggestion && (tv ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <View style={{ width: 150, aspectRatio: 16 / 9, borderRadius: radius.sm, overflow: 'hidden' }}>
            <Artwork path={picture} size="w342" style={{ width: '100%', height: '100%' }} />
          </View>
          {text}
        </View>
      ) : (
        <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          {!compact && picture && (
            <Pressable onPress={onPlay} accessibilityRole="button" accessibilityLabel={suggestion.title}>
              <Artwork path={picture} size="w780" style={{ width: '100%', aspectRatio: 16 / 9 }} />
            </Pressable>
          )}
          {text}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {suggestion && (
          <Pressable disabled={tv} onPress={onPlay} accessibilityRole="button" accessibilityLabel={t('player.play')} style={{ flex: 1, height: size.button, borderRadius: radius.md, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, ...ring(focused === 'next', colors.accent) }}>
            <Feather name="play" size={size.icon} color="#000" />
            <Text style={{ color: '#000', fontSize: size.text, fontWeight: '700' }} numberOfLines={1}>{t('player.play')}</Text>
          </Pressable>
        )}
        <Pressable disabled={tv} onPress={onStay} accessibilityRole="button" accessibilityLabel={t('player.watchCredits')} style={{ flex: suggestion ? undefined : 1, height: size.button, paddingHorizontal: tv ? 16 : 14, borderRadius: radius.md, backgroundColor: '#5a5a5a', alignItems: 'center', justifyContent: 'center', ...ring(focused === 'stay') }}>
          <Text style={{ color: '#fff', fontSize: tv ? size.text : 15, fontWeight: '600' }} numberOfLines={1}>{t('player.watchCredits')}</Text>
        </Pressable>
        <Pressable disabled={tv} onPress={onLeave} accessibilityRole="button" accessibilityLabel={t('player.backToMovie')} style={{ width: size.button, height: size.button, borderRadius: radius.md, backgroundColor: '#5a5a5a', alignItems: 'center', justifyContent: 'center', ...ring(focused === 'leave') }}>
          <Feather name="x" size={20} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}
