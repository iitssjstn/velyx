import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, FlatList, Image as RNImage, Pressable, Text, View, useWindowDimensions, type PressableProps } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Artwork, NewBadge, openCard } from './media';
import { CatalogBoundary, HereMark, StatePill, useOpenDiscover } from './Discover';
import { useTvFocus } from './useTvFocus';
import { DISCOVER_ROWS, discoverPath, mergePages, type DiscoverPage, type DiscoverRow, type SeerrResult } from '../lib/discover';
import { cardTile, discoverTile, heroPick, overHero, returnGate, rowScroll, tvPosterWidth, type TvTile } from '../lib/tvHome';
import { useSession } from '../lib/session';
import { continueLine } from '../lib/continue';
import { FactParts, Lift, OUTLINE_INK, buttonLook } from './ui';
import { TV_TOP_BAR } from './TvTopBar';
import { colors, radius } from '../lib/theme';
import type { Card, ContinueItem, HomeData } from '../lib/types';
import { resumeHref } from '../lib/resume';
import { continuePreview, rememberFor } from '../lib/preview';

export const SIDE = 48;
const GAP = 20;
/** The chosen poster or card grows a little, so it is easy to see where you are. */
const FOCUS_SCALE = 1.1;
/** How long moving to the next row takes (the owner: 250 ms was a little too quick). */
const GLIDE_MS = 420;
/** Soft start, long soft landing, like a swipe that comes to rest. */
const GLIDE = Easing.bezier(0.25, 0.1, 0.25, 1);
/** The corners inside a card's 3-point edge. */
const CARD_INNER = radius.md - 3;

/** A Pressable that knows it has the focus, for posters and buttons that change look when chosen. */
export function Focusable({ children, ...props }: Omit<PressableProps, 'children'> & { children: (focused: boolean) => ReactNode }) {
  const [focused, setFocused] = useState(false);
  const tvFocus = useTvFocus();
  return (
    <Pressable
      hasTVPreferredFocus={tvFocus.preferred}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        tvFocus.remember();
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
    >
      {children(focused)}
    </Pressable>
  );
}

/**
 * Shading over artwork that runs into the background colour, so text on it stays readable (the
 * website's hero gradients): from the left edge (`from` and `width` place it) or up from the bottom.
 * Inside a rounded card give it the card's `radius`: Android does not clip it to the card's corners,
 * which left small square corners under the card's rounded edge.
 */
export function Shade({ side, height = '60%', from = '0%', width = '75%', radius: r = 0 }: { side: 'left' | 'bottom'; height?: `${number}%`; from?: `${number}%`; width?: `${number}%`; radius?: number }) {
  return side === 'left' ? (
    <RNImage source={require('../../assets/shade-side.png')} resizeMode="stretch" tintColor={colors.bg} style={{ position: 'absolute', left: from, top: 0, bottom: 0, width, height: '100%' }} />
  ) : (
    <RNImage source={require('../../assets/shade.png')} resizeMode="stretch" tintColor={colors.bg} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height, borderRadius: r, transform: [{ scaleY: -1 }] }} />
  );
}

function HeroButton({ label, icon, primary, onPress, onFocus }: { label: string; icon: 'play' | 'info'; primary?: boolean; onPress: () => void; onFocus: () => void }) {
  return (
    <Focusable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onFocus={onFocus}>
      {(focused) => (
        // Play filled in grey-purple with a small glow, Details outlined (the owner's design).
        <View
          style={[
            { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 24, borderWidth: 2, borderColor: 'transparent' },
            primary ? buttonLook.filled : buttonLook.outlined,
            focused && { borderColor: colors.ink, transform: [{ scale: 1.05 }] },
          ]}
        >
          <Feather name={icon} size={18} color={primary ? colors.buttonInk : OUTLINE_INK} />
          <Text style={{ color: primary ? colors.buttonInk : OUTLINE_INK, fontSize: 16, fontWeight: '700' }}>{label}</Text>
        </View>
      )}
    </Focusable>
  );
}

function openContinueDetails(item: ContinueItem) {
  rememberFor(continuePreview(item));
  if (item.type === 'movie') router.push(`/movie/${item.id}`);
  else if (item.showId) router.push(`/show/${item.showId}`);
}

/** The website's hero: where you left off (or the newest title) over its artwork, with Play and Details. */
function Hero({ data, onFocus }: { data: HomeData; onFocus: () => void }) {
  const { t } = useSession();
  const { height } = useWindowDimensions();
  const pick = heroPick(data);
  if (!pick) return null;
  const cw = pick.kind === 'continue' ? pick.item : null;
  const card = pick.kind === 'card' ? pick.card : null;
  const title = cw ? cw.title : card!.title;
  const backdrop = cw ? (cw.imagePath ?? cw.posterPath) : (card!.backdropPath ?? card!.posterPath);
  const detail = cw ? continueLine(cw, t) : (card!.overview ?? '');
  const show = card?.type === 'show';
  const play = () => (cw ? router.push(resumeHref(cw.type, cw.id)) : card!.type === 'movie' ? router.push(`/play/movie/${card!.id}`) : openCard(card!));
  return (
    // Taller than before: the top bar lies over its top.
    <View style={{ height: Math.round(height * 0.62) + TV_TOP_BAR, backgroundColor: colors.surface }}>
      <Artwork path={backdrop} size="w1280" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity: 0.9 }} />
      <Shade side="left" />
      <Shade side="bottom" />
      <View style={{ position: 'absolute', left: SIDE, bottom: 28, width: '55%' }}>
        <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '700' }}>{cw ? t('home.pickUp') : t('home.recentlyAdded')}</Text>
        <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 46, lineHeight: 50, fontWeight: '700', letterSpacing: -0.5, marginTop: 6 }}>{title}</Text>
        {detail ? <Text numberOfLines={2} style={{ color: 'rgba(236,232,244,0.85)', fontSize: 16, lineHeight: 22, marginTop: 10 }}>{detail}</Text> : null}
        {cw && cw.percent > 0 && (
          <View style={{ height: 4, width: 260, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 12, overflow: 'hidden' }}>
            <View style={{ height: 4, width: `${Math.round(cw.percent)}%`, backgroundColor: colors.accent }} />
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 18 }}>
          <HeroButton primary label={t('player.play')} icon="play" onPress={play} onFocus={onFocus} />
          {!show && <HeroButton label={t('home.details')} icon="info" onPress={() => (cw ? openContinueDetails(cw) : openCard(card!))} onFocus={onFocus} />}
        </View>
      </View>
    </View>
  );
}

/** A poster as on the website: a ring in the accent colour when chosen, with its details over it. */
function Poster({ tile, width, onPress, onFocus }: { tile: TvTile; width: number; onPress: () => void; onFocus: () => void }) {
  return (
    <Focusable accessibilityRole="button" accessibilityLabel={tile.title} onPress={onPress} onFocus={onFocus} style={{ width }}>
      {(focused) => (
        <>
          <Lift focused={focused} scale={FOCUS_SCALE}>
          <View style={{ width, height: width * 1.5, borderRadius: radius.md, overflow: 'hidden', borderWidth: 3, borderColor: focused ? colors.accent : 'rgba(255,255,255,0.05)' }}>
            <Artwork path={tile.poster} size="w342" label={tile.title} style={{ width: '100%', height: '100%', borderRadius: CARD_INNER }} />
            {focused && (
              <>
                <Shade side="bottom" height="75%" radius={CARD_INNER} />
                <View style={{ position: 'absolute', left: 10, right: 10, bottom: tile.progress > 0 ? 16 : 10 }}>
                  <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 14, fontWeight: '700' }}>{tile.title}</Text>
                  {tile.facts ? <Text style={{ color: 'rgba(236,232,244,0.8)', fontSize: 12, marginTop: 3 }}>{tile.facts}</Text> : null}
                  {tile.airs ? <Text style={{ color: 'rgba(236,232,244,0.8)', fontSize: 12, marginTop: 2 }}>{tile.airs}</Text> : null}
                  {tile.rating ? <Text style={{ color: 'rgba(236,232,244,0.8)', fontSize: 12, marginTop: 2 }}><FactParts parts={[{ rating: tile.rating }]} size={12} /></Text> : null}
                  {tile.genres ? <Text numberOfLines={1} style={{ color: 'rgba(236,232,244,0.65)', fontSize: 12, marginTop: 2 }}>{tile.genres}</Text> : null}
                </View>
              </>
            )}
            {/* As on the website and the phone, bigger to see from the couch; hidden under the details. */}
            {!focused && <NewBadge text={tile.label} />}
            {tile.here ? <HereMark size={32} /> : tile.state && !focused ? <StatePill state={tile.state} size={13} /> : null}
            {tile.progress > 0 && (
              <View style={{ position: 'absolute', left: 8, right: 8, bottom: 6, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
                <View style={{ height: 3, width: `${Math.round(tile.progress * 100)}%`, backgroundColor: colors.accent }} />
              </View>
            )}
          </View>
          </Lift>
          <Text numberOfLines={1} style={{ color: focused ? colors.ink : 'rgba(236,232,244,0.9)', fontSize: 14, fontWeight: '500', marginTop: 8 }}>{tile.title}</Text>
          <Text numberOfLines={1} style={{ color: colors.faint, fontSize: 12 }}>{tile.sub || ' '}</Text>
        </>
      )}
    </Focusable>
  );
}

/** Continue Watching as on the website: wide artwork with progress, title and episode underneath. */
function ContinueCard({ item, onFocus }: { item: ContinueItem; onFocus: () => void }) {
  const { t } = useSession();
  const width = 300;
  return (
    <Focusable accessibilityRole="button" accessibilityLabel={item.title} onPress={() => router.push(resumeHref(item.type, item.id))} onFocus={onFocus} style={{ width }}>
      {(focused) => (
        <>
          <Lift focused={focused} scale={FOCUS_SCALE}>
          <View style={{ width, height: width * 0.5625, borderRadius: radius.md, overflow: 'hidden', borderWidth: 3, borderColor: focused ? colors.accent : 'rgba(255,255,255,0.05)' }}>
            <Artwork path={item.imagePath ?? item.posterPath} size="w780" label={item.title} style={{ width: '100%', height: '100%', borderRadius: CARD_INNER }} />
            <Shade side="bottom" height="50%" radius={CARD_INNER} />
            {focused && (
              <View style={{ position: 'absolute', left: 12, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.ink, borderRadius: radius.pill, paddingHorizontal: 12, height: 30 }}>
                <Feather name="play" size={14} color={colors.bg} />
                <Text style={{ color: colors.bg, fontSize: 13, fontWeight: '700' }}>{t('player.play')}</Text>
              </View>
            )}
            {item.percent > 0 && (
              <View style={{ position: 'absolute', left: 10, right: 10, bottom: 8, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' }}>
                <View style={{ height: 3, width: `${Math.round(item.percent)}%`, backgroundColor: colors.accent }} />
              </View>
            )}
          </View>
          </Lift>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: '500', marginTop: 8 }}>{item.title}</Text>
          {item.subtitle ? (
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
              {continueLine(item, t)}
            </Text>
          ) : null}
        </>
      )}
    </Focusable>
  );
}

function Row<T>({ title, items, keyOf, render, onEndReached }: { title: string; items: T[]; keyOf: (x: T) => string; render: (x: T, i: number) => ReactNode; onEndReached?: () => void }) {
  if (!items.length) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={{ color: colors.ink, fontSize: 20, fontWeight: '700', marginBottom: 12, paddingHorizontal: SIDE }}>{title}</Text>
      <FlatList
        horizontal
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => <>{render(item, index)}</>}
        initialNumToRender={8}
        windowSize={5}
        onEndReached={onEndReached}
        onEndReachedThreshold={2}
        // Room around the chosen poster, which grows and rises with its glow under it.
        contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 34, gap: GAP }}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

function DiscoverTvRow({ spec, width, onFocus, onOpen }: { spec: DiscoverRow; width: number; onFocus: () => void; onOpen: (item: SeerrResult) => void }) {
  const { api, t, serverUrl } = useSession();
  const q = useInfiniteQuery({
    queryKey: [serverUrl, 'discover', spec.row, spec.genre ?? null],
    queryFn: ({ pageParam }) => api.get<DiscoverPage>(discoverPath(spec, pageParam)),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    staleTime: 60_000,
  });
  const items = mergePages(q.data?.pages ?? []);
  const title = spec.genreName ? t(spec.title, { genre: t(spec.genreName) }) : t(spec.title);
  return (
    <Row
      title={title}
      items={items}
      keyOf={(x) => `${x.mediaType}-${x.tmdbId}`}
      render={(x) => <Poster tile={discoverTile(x, t)} width={width} onFocus={onFocus} onPress={() => onOpen(x)} />}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
    />
  );
}

/**
 * The home screen on a TV, built like the website's: the hero at the top, then the rows. The row
 * with the focus moves to the middle of the screen, so it is never half in view.
 */
export function TvHome({ data }: { data: HomeData }) {
  const { api, t, serverUrl, language } = useSession();
  const { height } = useWindowDimensions();
  const width = tvPosterWidth(height);
  const shift = useRef(new Animated.Value(0)).current;
  const tops = useRef(new Map<string, { y: number; height: number }>());
  const active = useRef('hero');
  const [rows, setRows] = useState(3);
  const seerr = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const { open } = useOpenDiscover();

  const view = useRef(0);
  const gate = useRef(returnGate()).current;
  const toActive = (glide = true) => {
    if (!gate.follows()) return;
    const at = tops.current.get(active.current);
    const hero = tops.current.get('hero');
    const onHero = active.current === 'hero' || !at;
    // Under the hero, the hero goes fully out of view and the top bar gets its background.
    const y = onHero ? 0 : rowScroll(at.y, at.height, view.current, hero ? hero.y + hero.height - TV_TOP_BAR : 0);
    overHero.set(onHero);
    // One move, like a swipe: a soft start and a long soft landing. A new press goes on from where
    // the rows are, so holding ↓ never waits.
    if (glide) Animated.timing(shift, { toValue: -y, duration: GLIDE_MS, easing: GLIDE, useNativeDriver: true }).start();
    else {
      shift.stopAnimation();
      shift.setValue(-y);
    }
  };
  const toActiveNow = useRef(toActive);
  toActiveNow.current = toActive;
  // Back from a title or the player: Home stays put while the focus finds its way back, then goes to
  // its row without a glide (it slid from the top down to the poster).
  useFocusEffect(
    useCallback(() => {
      gate.back(() => toActiveNow.current(false));
      return () => gate.away();
    }, [gate]),
  );
  const focusRow = (key: string, discoverIndex?: number) => () => {
    if (discoverIndex !== undefined && discoverIndex >= rows - 2) setRows((n) => Math.max(n, discoverIndex + 3));
    if (active.current === key) return;
    active.current = key;
    toActive();
  };
  const section = (key: string, node: ReactNode) => (
    <View
      key={key}
      onLayout={(e) => {
        tops.current.set(key, { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height });
        if (key === active.current) toActive();
      }}
    >
      {node}
    </View>
  );
  const cards = (key: string, title: string, list: Card[]) =>
    section(key, <Row title={title} items={list} keyOf={(c) => `${c.type}-${c.id}`} render={(c) => <Poster tile={cardTile(c, t, language)} width={width} onFocus={focusRow(key)} onPress={() => openCard(c)} />} />);

  const d = data;
  return (
    // The rows are moved, not scrolled: a scroll view moves on its own first to bring the chosen poster
    // into view (even with scrollsChildToFocus off), so going down took two steps.
    <View style={{ flex: 1, overflow: 'hidden' }} onLayout={(e) => (view.current = e.nativeEvent.layout.height)}>
      <Animated.View style={{ paddingBottom: height / 2, transform: [{ translateY: shift }] }}>
        {section('hero', <Hero data={d} onFocus={focusRow('hero')} />)}
        {section('continue', <Row title={t('home.continue')} items={d.continueWatching} keyOf={(c) => `${c.type}-${c.id}`} render={(c) => <ContinueCard item={c} onFocus={focusRow('continue')} />} />)}
        {cards('watchlist', t('home.watchlist'), d.watchlist ?? [])}
        {cards('recent', t('home.recentlyAdded'), d.recentlyAdded)}
        {cards('movies', t('home.movies'), d.movies)}
        {cards('shows', t('home.shows'), d.shows)}
        {cards('favorites', t('home.favorites'), d.favorites ?? [])}
        {seerr.data?.enabled && <CatalogBoundary side={SIDE} />}
        {seerr.data?.enabled &&
          DISCOVER_ROWS.slice(0, rows).map((spec, i) => {
            const key = `discover-${spec.row}-${spec.genre ?? ''}`;
            return section(key, <DiscoverTvRow spec={spec} width={width} onFocus={focusRow(key, i)} onOpen={(item) => void open(item)} />);
          })}
      </Animated.View>
    </View>
  );
}
