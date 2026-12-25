import { ActivityIndicator, Image, Text, useWindowDimensions, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { TrackLine } from '../lib/audioTrack';
import { formatClock } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { menuRows, visibleLines, type TvButton, type TvState, type TvTab } from '../lib/tvRemote';
import type { ThumbnailInfo } from '../lib/thumbnails';
import { SeekPreview } from './SeekPreview';

const ICONS: Record<TvButton, React.ComponentProps<typeof Feather>['name']> = {
  back: 'rotate-ccw',
  play: 'play',
  forward: 'rotate-cw',
  subtitles: 'message-square',
  audio: 'volume-2',
  next: 'skip-forward',
};

export interface TvPlayerProps {
  title: string;
  subtitle: string | null;
  position: number;
  duration: number;
  playing: boolean;
  loading: boolean;
  ended: boolean;
  /** The bar with the title and the time is up (after a key, while paused). */
  visible: boolean;
  state: TvState;
  buttons: TvButton[];
  tabs: TvTab[];
  /** The lines of each tab and which one is chosen now. */
  lines: Record<TvTab, (string | TrackLine)[]>;
  selected: Partial<Record<TvTab, number>>;
  /** Other lines that get a check too (the Voices mode that is on, next to the chosen audio track). */
  checked?: Partial<Record<TvTab, number[]>>;
  marks: number[];
  seekStep: number;
  /** "Skip intro" (or recap, credits) when offered. */
  skipLabel: string | null;
  /** The subtitle that is on (its name), shown as CC next to the time; null when off. */
  captions: string | null;
  /** The "Next episode" card: what comes next and the seconds left. */
  upNext: { label: string; countdown: number; ended: boolean } | null;
  /** Where the skip button and the next-episode card sit (above the bar while it shows). */
  overlayBottom: number;
  /** The question at the start: resume from `at`, or start over (null: not asked). */
  resume: { at: number } | null;
  /** Preview pictures of the seek bar, shown above it while stepping with ←/→ (`seeking`). */
  thumbnails?: ThumbnailInfo;
  seeking?: boolean;
}

/** Width of the menu on the right; subtitles keep to the left of it while it is open. */
export const TV_MENU_WIDTH = 440;

/** The buttons back, play and forward come first; the time follows the third. */
const TIME_AFTER = 2;
/** Height of the shaded strip behind the top and bottom of the controls. */
const FADE = 170;

/** Dark at the edge to clear, like the website's gradient: one smooth image, stretched (no gradient view in the app). */
function Fade({ from }: { from: 'top' | 'bottom' }) {
  return <Image source={require('../../assets/fade.png')} resizeMode="stretch" style={{ width: '100%', height: FADE, transform: from === 'bottom' ? [{ scaleY: -1 }] : [] }} />;
}

/**
 * The player's screen on Android TV / Google TV, drawn for the remote (keys: lib/tvRemote.ts), laid
 * out like the website's player: title at the top, the timeline at the bottom with the buttons and
 * the time under it, the menu on the right.
 */
export function TvPlayer(p: TvPlayerProps) {
  const { t } = useSession();
  const { height } = useWindowDimensions();
  const { state } = p;
  const menuLines = state.open === 'menu' ? visibleLines(p.lines[state.tab], state.item, menuRows(height)) : [];
  const backFocused = state.open === 'bar' && state.top;
  const fraction = p.duration > 0 ? Math.max(0, Math.min(1, p.position / p.duration)) : 0;
  const label = (b: TvButton) =>
    b === 'back' ? t('player.backSeconds', { n: p.seekStep }) : b === 'forward' ? t('player.forwardSeconds', { n: p.seekStep }) : b === 'play' ? (p.playing ? t('player.pause') : t('player.play')) : b === 'subtitles' ? t('player.subtitles') : b === 'audio' ? t('player.audio') : t('player.next');
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
      {p.resume ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center', gap: 18, padding: 48 }}>
          <Text style={{ color: '#fff', fontSize: 30, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{p.title}</Text>
          {p.subtitle ? <Text style={{ color: 'rgba(238,233,255,0.7)', fontSize: 18 }} numberOfLines={1}>{p.subtitle}</Text> : null}
          <Text style={{ color: colors.muted, fontSize: 18 }}>{t('player.resumeAsk')}</Text>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Choice label={t('player.resume', { time: formatClock(p.resume.at) })} focused={state.resumeFocus === 0} />
            <Choice label={t('player.fromStart')} focused={state.resumeFocus === 1} />
          </View>
        </View>
      ) : p.loading ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color="#fff" size="large" />
        </View>
      ) : !p.playing && !p.ended && state.open === 'none' ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 999, padding: 16 }}>
            <Feather name="pause" size={34} color="#fff" />
          </View>
        </View>
      ) : null}

      {p.visible && (
        <>
          {/* Top: title and episode, as in the website's player. */}
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
            <Fade from="top" />
            <View style={{ position: 'absolute', left: 40, right: 40, top: 28, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              {/* Back to where the player was opened from; ← from the first button of the row reaches it. */}
              {/* With the focus it can't be missed: filled white with a white ring, bigger, and its name beside it. */}
              <View style={{ padding: 3, borderRadius: 999, borderWidth: 2, borderColor: backFocused ? '#fff' : 'transparent', transform: [{ scale: backFocused ? 1.1 : 1 }] }}>
                <View accessibilityRole="button" accessibilityLabel={t('player.back')} accessibilityState={{ selected: backFocused }} style={{ height: 46, minWidth: 46, borderRadius: 23, paddingHorizontal: backFocused ? 18 : 0, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: backFocused ? '#fff' : 'rgba(255,255,255,0.12)' }}>
                  <Feather name="arrow-left" size={24} color={backFocused ? colors.bg : '#fff'} />
                  {backFocused && <Text style={{ color: colors.bg, fontSize: 18, fontWeight: '700' }}>{t('player.back')}</Text>}
                </View>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }} numberOfLines={1}>{p.title}</Text>
                {p.subtitle ? <Text style={{ color: 'rgba(238,233,255,0.7)', fontSize: 15 }} numberOfLines={1}>{p.subtitle}</Text> : null}
              </View>
            </View>
          </View>
          {/* Bottom: the timeline, then the buttons and the time (left) and the tracks (right). */}
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
            <Fade from="bottom" />
            <View style={{ position: 'absolute', left: 40, right: 40, bottom: 24, gap: 12 }}>
              <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)' }}>
                <View style={{ width: `${fraction * 100}%`, height: 5, borderRadius: 3, backgroundColor: colors.accent }} />
                {p.marks.map((m, i) => (
                  <View key={i} style={{ position: 'absolute', left: `${m * 100}%`, top: -3, width: 3, height: 11, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.75)' }} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 52 }}>
                {p.buttons.map((b, i) => {
                  const focused = state.open === 'bar' && !state.top && state.focus === i;
                  const button = (
                    <View key={b} accessibilityRole="button" accessibilityLabel={label(b)} accessibilityState={{ selected: focused }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? '#fff' : 'transparent', transform: [{ scale: focused ? 1.1 : 1 }] }}>
                      <Feather name={b === 'play' && p.playing ? 'pause' : ICONS[b]} size={b === 'play' ? 26 : 22} color={focused ? colors.bg : '#fff'} />
                    </View>
                  );
                  // After back, play and forward: the time, then the rest on the right (as on the website).
                  return i === TIME_AFTER ? [
                    button,
                    <Text key="time" style={{ flexShrink: 0, color: 'rgba(238,233,255,0.8)', fontSize: 16, marginLeft: 8, marginRight: 'auto' }}>
                      {formatClock(p.position)} <Text style={{ color: 'rgba(238,233,255,0.4)' }}>/ {formatClock(p.duration)}</Text>
                    </Text>,
                    p.captions ? (
                      <Text key="cc" accessibilityLabel={`${t('player.subtitles')}: ${p.captions}`} style={{ flexShrink: 1, maxWidth: 280, color: '#fff', fontSize: 14, fontWeight: '700', borderWidth: 2, borderColor: 'rgba(238,233,255,0.7)', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 3, marginRight: 12 }} numberOfLines={1} ellipsizeMode="tail">
                        CC · {p.captions}
                      </Text>
                    ) : null,
                  ] : button;
                })}
              </View>
            </View>
          </View>
        </>
      )}

      {p.seeking && p.duration > 0 && !p.resume && state.open !== 'menu' && (
        // Above the timeline (or where it would be): the picture at the time the steps aim at.
        <View style={{ position: 'absolute', left: 40, right: 40, bottom: 0 }}>
          <SeekPreview info={p.thumbnails} time={p.position} fraction={fraction} width={288} bottom={p.visible ? 24 + 5 + 12 + 52 + 16 : 48} fontSize={18} />
        </View>
      )}

      {p.skipLabel && !p.upNext && state.open === 'none' && (
        <View style={{ position: 'absolute', right: 48, bottom: p.overlayBottom, borderRadius: radius.pill, backgroundColor: '#fff', paddingHorizontal: 26, paddingVertical: 14 }}>
          <Text style={{ color: colors.bg, fontSize: 18, fontWeight: '700' }}>{p.skipLabel}</Text>
        </View>
      )}

      {p.upNext && state.open === 'none' && (
        <View style={{ position: 'absolute', right: 48, bottom: p.overlayBottom, width: 420, backgroundColor: 'rgba(20,18,28,0.95)', borderRadius: radius.lg, padding: 22, gap: 14, borderWidth: 1, borderColor: colors.line }}>
          <Text style={{ color: colors.muted, fontSize: 15 }}>{p.upNext.ended ? t('player.next') : `${t('player.next')} · ${Math.max(0, p.upNext.countdown)} s`}</Text>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }} numberOfLines={2}>{p.upNext.label}</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Choice label={t('player.playIn', { n: Math.max(0, p.upNext.countdown) })} focused={state.nextFocus === 0} />
            {!p.upNext.ended && <Choice label={t('player.watchCredits')} focused={state.nextFocus === 1} />}
          </View>
        </View>
      )}

      {state.open === 'menu' && (
        // Solid, so nothing of the bar or the picture shows through; as many lines as fit the screen.
        <View style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: TV_MENU_WIDTH, backgroundColor: colors.bg, borderLeftWidth: 1, borderLeftColor: colors.line, paddingTop: 32, paddingBottom: 24, paddingHorizontal: 28, gap: 16 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {p.tabs.map((tab) => (
              <View key={tab} style={{ borderRadius: radius.pill, paddingHorizontal: p.tabs.length > 3 ? 12 : 18, paddingVertical: 8, backgroundColor: tab === state.tab ? colors.button : 'rgba(255,255,255,0.08)' }}>
                <Text style={{ color: tab === state.tab ? colors.buttonInk : colors.ink, fontSize: p.tabs.length > 4 ? 13 : p.tabs.length > 3 ? 15 : 17, fontWeight: '600' }}>{tab === 'subtitles' ? t('player.subtitles') : tab === 'style' ? t('player.subtitleStyleTab') : tab === 'online' ? t('player.online') : tab === 'improve' ? t('player.improve') : t('player.audio')}</Text>
              </View>
            ))}
          </View>
          <View style={{ gap: 6 }}>
            {menuLines[0]?.more.above ? <Feather name="chevron-up" size={18} color={colors.muted} style={{ alignSelf: 'center', marginTop: -10, marginBottom: -8 }} /> : null}
            {menuLines.map(({ text, index }) => {
              const focused = index === state.item;
              const chosen = index === p.selected[state.tab] || (p.checked?.[state.tab]?.includes(index) ?? false);
              return (
                <View key={index} accessibilityRole="radio" accessibilityState={{ selected: chosen }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: focused ? '#fff' : 'transparent' }}>
                  {chosen ? <Feather name="check" size={20} color={focused ? colors.bg : colors.accent} /> : <View style={{ width: 20 }} />}
                  <Text style={{ color: focused ? colors.bg : colors.ink, fontSize: 18, flex: 1 }} numberOfLines={1}>
                    {typeof text === 'string' ? text : text.label}
                    {typeof text !== 'string' && text.note ? <Text style={{ color: focused ? colors.button : colors.muted, fontSize: 14 }}>{`   ${text.note}`}</Text> : null}
                  </Text>
                </View>
              );
            })}
            {menuLines[menuLines.length - 1]?.more.below ? <Feather name="chevron-down" size={18} color={colors.muted} style={{ alignSelf: 'center', marginTop: -4 }} /> : null}
          </View>
        </View>
      )}
    </View>
  );
}


function Choice({ label, focused }: { label: string; focused: boolean }) {
  return (
    <View style={{ borderRadius: radius.pill, paddingHorizontal: 20, paddingVertical: 12, backgroundColor: focused ? '#fff' : 'rgba(255,255,255,0.1)' }}>
      <Text style={{ color: focused ? colors.bg : colors.ink, fontSize: 17, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}
