import { useEffect, useState } from 'react';
import { FlatList, Platform, Text, View, useWindowDimensions, type ListRenderItem } from 'react-native';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { imagePath, progressFraction, type ImageSize } from '../lib/format';
import { gridLayout, isWide } from '../lib/layout';
import { ARTWORK_RETRY_MS, rememberPreview } from '../lib/preview';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import type { Card } from '../lib/types';
import { airsLine, newLabelText } from '../lib/tvHome';
import { FocusPressable, FocusRing, Lift, shelfPadding, Heading, ProgressLine, styles } from './ui';

/** Artwork from the server's image cache (the request carries the app's token). */
export function Artwork({ path, size, style, label }: { path: string | null | undefined; size: ImageSize; style: object; label?: string }) {
  const { api } = useSession();
  const p = imagePath(path, size);
  const uri = p ? api.url(p) : null;
  // A poster that did not come (the server was busy, the connection dropped) is asked once more.
  // 0: first try, 1: waiting, 2: second try, 3: given up. Another picture starts afresh.
  const [tries, setTries] = useState(0);
  useEffect(() => setTries(0), [uri]);
  useEffect(() => {
    if (tries !== 1) return;
    const timer = setTimeout(() => setTries((n) => (n === 1 ? 2 : n)), ARTWORK_RETRY_MS);
    return () => clearTimeout(timer);
  }, [tries]);
  return (
    <View style={[{ backgroundColor: colors.raised, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {uri && tries !== 1 && tries < 3 ? (
        <Image key={tries} source={{ uri, headers: api.headers() }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} accessibilityIgnoresInvertColors onError={() => setTries((n) => (n === 0 ? 1 : 3))} />
      ) : (
        label && <Text style={{ color: colors.muted, padding: 8, textAlign: 'center' }} numberOfLines={3}>{label}</Text>
      )}
    </View>
  );
}

/** Opens a title; what the card shows of it is kept, for its screen to show while the rest loads. */
export function openCard(card: Pick<Card, 'type' | 'id'> & Partial<Pick<Card, 'title' | 'posterPath' | 'backdropPath'>>) {
  if (card.title) rememberPreview(card.type, card.id, { title: card.title, posterPath: card.posterPath ?? null, backdropPath: card.backdropPath ?? null });
  router.push(card.type === 'movie' ? `/movie/${card.id}` : `/show/${card.id}`);
}

/** "New" or "New episode" in the top left of a poster (as on the website); bigger on a TV. */
export function NewBadge({ text }: { text: string | null }) {
  if (!text) return null;
  const tv = Platform.isTV;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: tv ? 8 : 6, left: tv ? 8 : 6, borderRadius: 999, backgroundColor: colors.accent, paddingHorizontal: tv ? 9 : 7, paddingVertical: tv ? 3 : 2 }}>
      <Text style={{ color: colors.bg, fontSize: tv ? 13 : 11, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function PosterCard({ card, width, onFocus }: { card: Card; width?: number; onFocus?: () => void }) {
  const wide = useWide();
  width = width ?? (wide ? 150 : 120);
  const progress = card.type === 'movie' ? progressFraction(card.progress) : 0;
  const { t, language } = useSession();
  const airs = airsLine(card, t, language);
  return (
    <FocusPressable accessibilityRole="button" accessibilityLabel={card.title} onPress={() => openCard(card)} onFocus={onFocus} style={{ width }}>
      {(focused) => (
        <>
          <Lift focused={focused}>
            <Artwork path={card.posterPath} size="w342" label={card.title} style={{ width, height: width * 1.5, borderRadius: radius.md }} />
            <NewBadge text={newLabelText(card, t)} />
            <FocusRing focused={focused} />
          </Lift>
          {progress > 0 && (
            <View style={{ marginTop: 4 }}>
              <ProgressLine fraction={progress} />
            </View>
          )}
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, marginTop: 6 }}>{card.title}</Text>
          {airs || card.year ? <Text numberOfLines={1} style={{ color: colors.faint, fontSize: 12 }}>{airs ?? card.year}</Text> : null}
        </>
      )}
    </FocusPressable>
  );
}

export function Shelf({ title, cards, more }: { title: string; cards: Card[]; more?: { label: string; href: Href } }) {
  if (!cards.length) return null;
  return (
    <View style={{ marginBottom: 24 }}>
      {more ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingRight: 16 }}>
          <Heading>{title}</Heading>
          <FocusPressable accessibilityRole="link" accessibilityLabel={`${title}: ${more.label}`} hitSlop={10} onPress={() => router.push(more.href)} style={Platform.isTV ? styles.tvLink : undefined}>
            <Text style={{ color: colors.accent, fontWeight: '600' }}>{more.label}</Text>
          </FocusPressable>
        </View>
      ) : (
        <Heading>{title}</Heading>
      )}
      <FlatList
        horizontal
        data={cards}
        keyExtractor={(c) => `${c.type}-${c.id}`}
        renderItem={({ item }) => <PosterCard card={item} />}
        contentContainerStyle={shelfPadding}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

/** Columns and poster width for a grid: three across on a phone, more on a tablet or in landscape. */
export function useGrid() {
  return gridLayout(useWindowDimensions().width, Platform.isTV);
}

export const renderPoster =
  (width: number, onFocus?: () => void): ListRenderItem<Card> =>
  ({ item }) => <PosterCard card={item} width={width} onFocus={onFocus} />;

/** Tablets and phones in landscape: layouts use the width instead of stretching the phone layout. */
export function useWide(): boolean {
  return isWide(useWindowDimensions().width);
}
