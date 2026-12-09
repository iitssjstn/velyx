import { useState, useSyncExternalStore } from 'react';
import { RefreshControl, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Shelf, useWide } from '../../components/media';
import { ContinueTallShelf, HomeChips, PhoneHeroCard } from '../../components/PhoneHome';
import { DiscoverShelves } from '../../components/Discover';
import { ShelvesSkeleton } from '../../components/Skeleton';
import { ErrorState, styles } from '../../components/ui';
import { Logo } from '../../components/Logo';
import { TV } from '../../components/screen';
import { TvHome } from '../../components/TvHome';
import { CastIcon } from '../../components/CastIcon';
import { UpdateBadge } from '../../components/UpdateBadge';
import { NoticeBadge } from '../../components/NoticeBadge';
import { useSession } from '../../lib/session';
import { colors } from '../../lib/theme';
import type { HomeData } from '../../lib/types';
import { homeReset } from '../../lib/idleReset';

export default function Home() {
  const { api, t, serverUrl } = useSession();
  const q = useQuery({ queryKey: [serverUrl, 'home'], queryFn: () => api.get<HomeData>('/api/home') });
  const wide = useWide();
  // After a while without use the TV comes back here: Home starts fresh (top, first row).
  const resets = useSyncExternalStore(homeReset.subscribe, () => homeReset.count);
  // Catalog rows (with Seerr) load a few at a time, as the screen is scrolled down.
  const [rows, setRows] = useState(4);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y > contentSize.height - 800) setRows((n) => n + 3);
  };
  if (q.isLoading)
    return (
      <SafeAreaView edges={['top']} style={styles.screen}>
        {/* On a TV the logo is in the bar at the top (TvTopBar). */}
        {!TV && (
          <View style={{ padding: 16, paddingBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Logo />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <UpdateBadge size={26} />
              <NoticeBadge size={26} />
              <CastIcon size={26} color={colors.ink} />
            </View>
          </View>
        )}
        <ShelvesSkeleton poster={wide ? 150 : 120} />
      </SafeAreaView>
    );
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const empty = !d.continueWatching.length && !d.recentlyAdded.length && !d.movies.length && !d.shows.length;
  // A TV has its own home screen: a big title, the genres and rows that open up (TvHome).
  if (TV && !empty)
    return (
      <View style={styles.screen}>
        <TvHome key={resets} data={d} />
      </View>
    );
  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView onScroll={onScroll} scrollEventThrottle={250} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.accent} colors={[colors.accent]} />} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* On a TV the logo is in the bar at the top (TvTopBar). */}
        {!TV && (
          <View style={{ padding: 16, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Logo />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <UpdateBadge size={26} />
              <NoticeBadge size={26} />
              <CastIcon size={26} color={colors.ink} />
            </View>
          </View>
        )}
        {/* Series, Movies, Genres and Collections: on a phone these replaced their tabs. */}
        {!TV && <HomeChips />}
        {!TV && !empty && <PhoneHeroCard data={d} />}
        {empty && <Text style={[styles.muted, { paddingHorizontal: 16 }]}>{t('home.empty')}</Text>}
        <ContinueTallShelf title={t('home.continue')} items={d.continueWatching} />
        <Shelf title={t('home.recentlyAdded')} cards={d.recentlyAdded} />
        <Shelf title={t('home.watchlist')} cards={d.watchlist ?? []} more={{ label: t('home.seeAll'), href: '/list/watchlist' }} />
        <Shelf title={t('home.movies')} cards={d.movies} />
        <Shelf title={t('home.shows')} cards={d.shows} />
        <Shelf title={t('home.favorites')} cards={d.favorites ?? []} more={{ label: t('home.seeAll'), href: '/list/favorites' }} />
        <DiscoverShelves rows={rows} />
      </ScrollView>
    </SafeAreaView>
  );
}
