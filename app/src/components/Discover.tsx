import { Feather } from '@expo/vector-icons';
import { ActivityIndicator, FlatList, Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Artwork, useWide } from './media';
import { FocusPressable, FocusRing, Lift, shelfPadding, Heading } from './ui';
import { catalogOnly, DISCOVER_ROWS, discoverHref, discoverPath, discoverTarget, mergePages, requestTone, type DiscoverPage, type DiscoverRow, type RequestState, type SeerrResult } from '../lib/discover';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { catalogPreview, rememberFor } from '../lib/preview';

/**
 * Titles from Seerr for a search, when Seerr is set up: only what is not here (the library has
 * results of its own). Nothing is asked of Seerr without it.
 */
export function useCatalogSearch(query: string | null) {
  const { api, serverUrl } = useSession();
  const status = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const q = useQuery({
    queryKey: [serverUrl, 'seerr', 'search', query],
    queryFn: ({ signal }) => api.get<{ results?: SeerrResult[] }>(`/api/seerr/search?q=${encodeURIComponent(query!)}`, { signal }),
    enabled: !!query && !!status.data?.enabled,
    staleTime: 60_000,
    retry: false,
  });
  return { results: query ? catalogOnly(q.data?.results) : [], isFetching: q.isFetching };
}

/** Opens a title from the catalog on its local detail page, or its request page if not here. */
export function useOpenDiscover() {
  const open = (item: SeerrResult) => {
    rememberFor(catalogPreview(item));
    router.push(discoverTarget(item) as never);
  };
  return { open, busy: false };
}

/** On this server: a green check at the top right of a poster, as on the website (bigger on a TV). */
export function HereMark({ size = 24 }: { size?: number }) {
  return (
    <View
      style={{ position: 'absolute', top: 6, right: 6, width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ok, alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0, 0, 0, 0.6)' }}
    >
      <Feather name="check" size={Math.round(size * 0.66)} color={colors.bg} />
    </View>
  );
}

/** Where a request stands, as a label at the bottom of a poster, in the colour the website uses. */
export function StatePill({ state, size = 11 }: { state: RequestState; size?: number }) {
  const { t } = useSession();
  return (
    <View style={{ position: 'absolute', left: 6, right: 6, bottom: 6, alignItems: 'center' }}>
      <Text
        numberOfLines={1}
        style={{ backgroundColor: 'rgba(20,18,28,0.88)', color: colors[requestTone(state)], fontSize: size, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, overflow: 'hidden' }}
      >
        {t(`request.state.${state}`)}
      </Text>
    </View>
  );
}

/** The line above the catalog rows: what is below may not be on this server (as on the website). */
export function CatalogBoundary({ side = 16 }: { side?: number }) {
  const { t } = useSession();
  return (
    <View style={{ marginHorizontal: side, marginTop: 28, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line }}>
      <Text style={{ color: colors.ink, fontSize: Platform.isTV ? 18 : 15, fontWeight: '700' }}>{t('discover.catalogLabel')}</Text>
      <Text style={{ color: colors.faint, fontSize: Platform.isTV ? 15 : 13, marginTop: 2 }}>{t('discover.catalogHint')}</Text>
    </View>
  );
}

export function DiscoverCard({ item, onPress, width, onFocus }: { item: SeerrResult; onPress: () => void; width: number; onFocus?: () => void }) {
  const { t } = useSession();
  return (
    <FocusPressable accessibilityRole="button" accessibilityLabel={item.inLibrary ? `${item.title}, ${t('discover.inLibrary')}` : item.title} onPress={onPress} onFocus={onFocus} style={{ width }}>
      {(focused) => (
        <>
          <Lift focused={focused}>
            <Artwork path={item.posterPath} size="w342" label={item.title} style={{ width, height: width * 1.5, borderRadius: radius.md }} />
            {item.inLibrary ? <HereMark /> : item.state ? <StatePill state={item.state} /> : null}
            <FocusRing focused={focused} />
          </Lift>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, marginTop: 6 }}>{item.title}</Text>
          <Text style={{ color: colors.faint, fontSize: 12 }}>
            {item.mediaType === 'movie' ? t('request.movie') : t('request.show')}
            {item.year ? ` · ${item.year}` : ''}
          </Text>
        </>
      )}
    </FocusPressable>
  );
}

/** One row of the catalog; its next page loads when it is scrolled to the end. */
function DiscoverShelf({ spec, onOpen }: { spec: DiscoverRow; onOpen: (item: SeerrResult) => void }) {
  const { api, t, serverUrl } = useSession();
  const width = useWide() ? 150 : 120;
  const q = useInfiniteQuery({
    queryKey: [serverUrl, 'discover', spec.row, spec.genre ?? null],
    queryFn: ({ pageParam }) => api.get<DiscoverPage>(discoverPath(spec, pageParam)),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    // Short: what is in the library (or was removed from it) shows within a minute, not ten.
    staleTime: 60_000,
  });
  const items = mergePages(q.data?.pages ?? []);
  // Nothing (or Seerr away): the row is left out.
  if (!q.isLoading && items.length === 0) return null;
  const title = spec.genreName ? t(spec.title, { genre: t(spec.genreName) }) : t(spec.title);
  return (
    <View style={{ marginBottom: 24 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingRight: 16 }}>
        <Heading>{title}</Heading>
        <FocusPressable accessibilityRole="link" accessibilityLabel={`${title}: ${t('home.seeAll')}`} hitSlop={10} onPress={() => router.push(discoverHref(spec) as never)}>
          <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('home.seeAll')}</Text>
        </FocusPressable>
      </View>
      {q.isLoading ? (
        <View style={{ height: width * 1.5, justifyContent: 'center' }}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(r) => `${r.mediaType}-${r.tmdbId}`}
          renderItem={({ item }) => <DiscoverCard item={item} width={width} onPress={() => onOpen(item)} />}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
          onEndReachedThreshold={1.5}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={colors.accent} style={{ marginHorizontal: 16, height: width * 1.5 }} /> : null}
          contentContainerStyle={shelfPadding}
          showsHorizontalScrollIndicator={false}
        />
      )}
    </View>
  );
}

/**
 * With Seerr on the server: everything else there is to watch, in rows under the library. `rows`
 * grows as the home screen is scrolled, so rows further down are only loaded when they are near.
 */
export function DiscoverShelves({ rows }: { rows: number }) {
  const { api, serverUrl } = useSession();
  const status = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const { open } = useOpenDiscover();
  if (!status.data?.enabled) return null;
  return (
    <>
      <CatalogBoundary />
      {DISCOVER_ROWS.slice(0, rows).map((spec) => (
        <DiscoverShelf key={`${spec.row}-${spec.genre ?? ''}`} spec={spec} onOpen={(item) => void open(item)} />
      ))}
    </>
  );
}
