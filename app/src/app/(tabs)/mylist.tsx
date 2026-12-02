import { useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { renderPoster, useGrid } from '../../components/media';
import { GridSkeleton } from '../../components/Skeleton';
import { ErrorState, FocusPressable, styles } from '../../components/ui';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';
import type { Card } from '../../lib/types';

const LISTS = ['watchlist', 'favorites'] as const;

/** My list (phone): the watchlist and the favorites in one tab, switched with the buttons at the top. */
export default function MyList() {
  const { api, t, serverUrl } = useSession();
  const [list, setList] = useState<(typeof LISTS)[number]>('watchlist');
  const { columns, itemWidth, side, gap } = useGrid();
  // The same query as the full lists, so adding on a title page shows here at once.
  const q = useQuery({ queryKey: [serverUrl, 'list', list], queryFn: () => api.get<Card[]>(`/api/${list}`) });
  return (
    <View style={styles.screen}>
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: side, paddingTop: 8, paddingBottom: 4 }}>
        {LISTS.map((l) => {
          const on = l === list;
          return (
            <FocusPressable
              key={l}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setList(l)}
              style={{ borderRadius: radius.pill, paddingHorizontal: 15, paddingVertical: 7, borderWidth: 1, borderColor: on ? colors.button : colors.outline, backgroundColor: on ? colors.button : 'transparent' }}
            >
              <Text style={{ color: on ? colors.buttonInk : colors.ink, fontSize: 14, fontWeight: on ? '700' : '400' }}>{t(l === 'favorites' ? 'lists.favorites' : 'lists.watchlist')}</Text>
            </FocusPressable>
          );
        })}
      </View>
      {q.isLoading ? (
        <GridSkeleton />
      ) : !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <FlatList
          key={`${list}-${columns}`}
          data={q.data}
          numColumns={columns}
          keyExtractor={(c) => `${c.type}-${c.id}`}
          renderItem={renderPoster(itemWidth)}
          columnWrapperStyle={{ gap }}
          contentContainerStyle={{ padding: side, gap: gap + 4 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.accent} colors={[colors.accent]} />}
          ListEmptyComponent={<Text style={styles.muted}>{t(list === 'favorites' ? 'lists.emptyFavorites' : 'lists.emptyWatchlist')}</Text>}
        />
      )}
    </View>
  );
}
