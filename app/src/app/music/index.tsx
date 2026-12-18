import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Stack, router, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Chips } from '../../components/Admin';
import { AlbumTile, Cover, GenreTile, MusicMiniBar, QuickPick, RadioTile, TrackRow } from '../../components/Music';
import { Button, ErrorState, Loading, styles } from '../../components/ui';
import { useDebounced } from '../../components/useDebounced';
import { albumGrid, musicApi, musicGreeting, quickPicks, tvMusicLayout, type MusicAlbumCard, type MusicArtistCard, type MusicTrack, type Page } from '../../lib/music';
import { RequestResults } from '../../components/RequestResults';
import { useSession } from '../../lib/session';
import { musicRequestsApi } from '../../lib/musicRequests';
import { rowScroll } from '../../lib/tvHome';
import { colors, radius } from '../../lib/theme';

type Tab = 'overview' | 'albums' | 'artists' | 'genres' | 'tracks' | 'favorites' | 'requests';
type Sort = 'added' | 'title' | 'artist' | 'year';
const PAGE = 60;

/** Music on a phone or tablet: an overview, albums, artists, tracks and favorites, and one search over them. */
export default function Music() {
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const [tab, setTab] = useState<Tab>('overview');
  const [sort, setSort] = useState<Sort>('added');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);
  const overview = useQuery({ queryKey: [serverUrl, 'music'], queryFn: () => music.overview() });
  // Asking for albums: only with Lidarr set up, and for people who may ask for things.
  const requestStatus = useQuery({ queryKey: [serverUrl, 'music', 'requests', 'status'], queryFn: () => musicRequestsApi(api).status() });
  const canRequest = requestStatus.data?.enabled ?? false;
  const openRequests = () => router.push('/music/requests' as Href);
  const { width } = useWindowDimensions();
  const grid = albumGrid(width);
  const tv = Platform.isTV ? tvMusicLayout(width) : null;
  const shelf = tv ? tv.shelf : grid.shelfWidth;
  // TV: Vidalune scrolls the overview itself, so the row with the focus (with its heading) sits in the
  // middle of the screen in one move, instead of Android nudging it just into view at the bottom.
  const scroll = useRef<ScrollView>(null);
  const visible = useRef(0);
  const rows = useRef(new Map<string, { y: number; h: number }>());
  const active = useRef<string | null>(null);
  const place = (key: string) => {
    const r = rows.current.get(key);
    if (r) scroll.current?.scrollTo({ y: rowScroll(r.y, r.h, visible.current), animated: true });
  };
  const row = (key: string): RowPlace =>
    tv
      ? {
          onLayout: (y: number, h: number) => {
            rows.current.set(key, { y, h });
            if (active.current === key) place(key);
          },
          onFocus: () => {
            active.current = key;
            place(key);
          },
        }
      : {};

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: t('music.title') }} />
      <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 16 }}>
          <Feather name="search" size={17} color={colors.muted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t(canRequest ? 'music.searchAll' : 'music.search')}
            placeholderTextColor={colors.faint}
            accessibilityLabel={t(canRequest ? 'music.searchAll' : 'music.search')}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={{ flex: 1, color: colors.ink, fontSize: 15 }}
          />
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('search.clear')} hitSlop={10} onPress={() => setText('')}>
              <Feather name="x" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        {!q ? (
          <Chips
            value={tab}
            onChange={(next) => (next === 'requests' ? openRequests() : setTab(next))}
            choices={[
              { value: 'overview', label: t('music.overview') },
              { value: 'albums', label: t('music.albums') },
              { value: 'artists', label: t('music.artists') },
              { value: 'genres', label: t('music.genres') },
              { value: 'tracks', label: t('music.tracks') },
              { value: 'favorites', label: t('music.favorites') },
              ...(canRequest ? [{ value: 'requests' as const, label: t('musicRequests.title') }] : []),
            ]}
          />
        ) : null}
        {!q && tab === 'albums' ? (
          <Chips
            value={sort}
            onChange={setSort}
            choices={[
              { value: 'added', label: t('music.sortAdded') },
              { value: 'title', label: t('music.sortTitle') },
              { value: 'artist', label: t('music.sortArtist') },
              { value: 'year', label: t('music.sortYear') },
            ]}
          />
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        {overview.isLoading ? (
          <Loading />
        ) : !overview.data ? (
          <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
        ) : !overview.data.albums && !q ? (
          <View style={{ padding: 24, gap: 6 }}>
            <Text style={{ color: colors.ink, fontSize: 17, fontWeight: '700' }}>{t('music.empty')}</Text>
            <Text style={styles.muted}>{t('music.emptyHint')}</Text>
            {canRequest ? <View style={{ marginTop: 10, alignSelf: 'flex-start' }}><Button label={t('musicRequests.open')} onPress={openRequests} /></View> : null}
          </View>
        ) : q ? (
          <SearchResults q={q} grid={grid} canRequest={canRequest} />
        ) : tab === 'overview' ? (
          <ScrollView
            ref={scroll}
            scrollsChildToFocus={tv ? false : undefined}
            onLayout={(e) => (visible.current = e.nativeEvent.layout.height)}
            contentContainerStyle={{ paddingVertical: 12, paddingBottom: tv ? 120 : 12, gap: 20 }}
          >
            <Text style={{ color: colors.ink, fontSize: 24, fontWeight: '800', paddingHorizontal: 16 }}>{t(musicGreeting(new Date().getHours()))}</Text>
            <QuickPicks albums={quickPicks(overview.data.recentlyPlayed, overview.data.recentlyAdded)} width={width} tile={tv?.pick} {...row('picks')} />
            {overview.data.radio && !overview.data.radio.ready ? (
              <View style={{ gap: 4, paddingHorizontal: 16 }}>
                <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700' }}>{t('music.radioForYou')}</Text>
                <Text style={styles.muted}>{t('music.radioNotYet', { plays: overview.data.radio.plays, artists: overview.data.radio.artists, needPlays: overview.data.radio.needPlays, needArtists: overview.data.radio.needArtists })}</Text>
              </View>
            ) : null}
            {overview.data.radioArtists?.length || overview.data.radioGenres?.length ? (
              <View style={{ gap: 4 }} onLayout={(e) => row('radio').onLayout?.(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
                <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 }}>{t('music.radioForYou')}</Text>
                <Text style={[styles.muted, { paddingHorizontal: 16, marginBottom: 6 }]}>{t('music.radioForYouHint')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: tv ? TV_ROW_TOP : 0, paddingBottom: tv ? TV_ROW_BOTTOM : 0, gap: tv ? 20 : 12 }}>
                  {(overview.data.radioGenres ?? []).map((g) => (
                    <RadioTile key={`g-${g.genre}`} genre={g} width={shelf} onFocus={row('radio').onFocus} />
                  ))}
                  {(overview.data.radioArtists ?? []).map((a) => (
                    <RadioTile key={a.id} artist={a} width={shelf} onFocus={row('radio').onFocus} />
                  ))}
                </ScrollView>
              </View>
            ) : null}
            <AlbumShelf title={t('music.recentlyPlayed')} albums={overview.data.recentlyPlayed} width={shelf} {...row('played')} />
            <AlbumShelf title={t('music.recentlyAdded')} albums={overview.data.recentlyAdded} width={shelf} {...row('added')} />
          </ScrollView>
        ) : tab === 'albums' ? (
          <AlbumList key={sort} grid={grid} queryKey={['albums', sort]} load={(offset) => music.albums({ sort, limit: PAGE, offset })} />
        ) : tab === 'artists' ? (
          <ArtistList queryKey={['artists']} load={(offset) => music.artists({ limit: PAGE, offset })} />
        ) : tab === 'genres' ? (
          <Genres grid={grid} />
        ) : tab === 'tracks' ? (
          <TrackList queryKey={['tracks']} load={(offset) => music.tracks({ limit: PAGE, offset })} />
        ) : (
          <Favorites grid={grid} />
        )}
      </View>
      <MusicMiniBar />
    </View>
  );
}

type Grid = ReturnType<typeof albumGrid>;

function usePaged<T>(queryKey: unknown[], load: (offset: number) => Promise<Page<T>>) {
  const { serverUrl } = useSession();
  const q = useInfiniteQuery({
    queryKey: [serverUrl, 'music', ...queryKey],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length ? loaded : undefined;
    },
  });
  return { q, items: q.data?.pages.flatMap((p) => p.items) ?? [], more: () => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage() };
}

function Footer({ busy }: { busy: boolean }) {
  return busy ? <ActivityIndicator color={colors.accent} style={{ margin: 16 }} /> : null;
}

function AlbumList({ grid, queryKey, load, header }: { grid: Grid; queryKey: unknown[]; load: (offset: number) => Promise<Page<MusicAlbumCard>>; header?: React.ReactElement }) {
  const { t } = useSession();
  const { q, items, more } = usePaged(queryKey, load);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <FlatList
      key={grid.columns}
      data={items}
      numColumns={grid.columns}
      keyExtractor={(a) => String(a.id)}
      renderItem={({ item }) => <AlbumTile album={item} width={grid.itemWidth} />}
      columnWrapperStyle={{ gap: grid.gap }}
      contentContainerStyle={{ padding: 16, gap: grid.gap + 4 }}
      onEndReached={more}
      onEndReachedThreshold={1.5}
      ListHeaderComponent={header}
      ListFooterComponent={<Footer busy={q.isFetchingNextPage} />}
      ListEmptyComponent={<Text style={styles.muted}>{t('music.noResults')}</Text>}
    />
  );
}

function ArtistRow({ artist }: { artist: MusicArtistCard }) {
  const { t } = useSession();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={artist.name}
      onPress={() => router.push(`/music/artist/${artist.id}` as Href)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: pressed ? colors.surface : 'transparent' })}
    >
      <Cover path={artist.cover} size={48} round />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.ink, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{artist.name}</Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{t('music.albumCount', { n: artist.albums })}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.muted} />
    </Pressable>
  );
}

function ArtistList({ queryKey, load }: { queryKey: unknown[]; load: (offset: number) => Promise<Page<MusicArtistCard>> }) {
  const { t } = useSession();
  const { q, items, more } = usePaged(queryKey, load);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <FlatList
      data={items}
      keyExtractor={(a) => String(a.id)}
      renderItem={({ item }) => <ArtistRow artist={item} />}
      contentContainerStyle={{ paddingVertical: 8 }}
      onEndReached={more}
      onEndReachedThreshold={1.5}
      ListFooterComponent={<Footer busy={q.isFetchingNextPage} />}
      ListEmptyComponent={<Text style={[styles.muted, { padding: 16 }]}>{t('music.noResults')}</Text>}
    />
  );
}

function TrackList({ queryKey, load }: { queryKey: unknown[]; load: (offset: number) => Promise<Page<MusicTrack>> }) {
  const { t } = useSession();
  const { q, items, more } = usePaged(queryKey, load);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <FlatList
      data={items}
      keyExtractor={(tr) => String(tr.id)}
      renderItem={({ item }) => <TrackRow track={item} list={items} showCover />}
      contentContainerStyle={{ paddingVertical: 8 }}
      onEndReached={more}
      onEndReachedThreshold={1.5}
      ListFooterComponent={<Footer busy={q.isFetchingNextPage} />}
      ListEmptyComponent={<Text style={[styles.muted, { padding: 16 }]}>{t('music.noResults')}</Text>}
    />
  );
}

/**
 * The quick picks: two columns of wide tiles (what was played last, then what came in). On a TV one row of
 * large covers instead, with room below for the glow of the cover that has the focus.
 */
function QuickPicks({ albums, width, tile: tvTile, onLayout, onFocus }: { albums: MusicAlbumCard[]; width: number; tile?: number } & RowPlace) {
  if (!albums.length) return null;
  if (tvTile) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => onLayout?.(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: TV_ROW_TOP, paddingBottom: TV_ROW_BOTTOM, gap: 20 }}
      >
        {albums.map((a) => (
          <AlbumTile key={a.id} album={a} width={tvTile} onFocus={onFocus} />
        ))}
      </ScrollView>
    );
  }
  const tile = Math.floor((Math.min(width, 900) - 16 * 2 - 8) / 2);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 }}>
      {albums.map((a) => (
        <QuickPick key={a.id} album={a} width={tile} />
      ))}
    </View>
  );
}

/** TV: room above a row for the cover that rises, and below it for its glow. */
const TV_ROW_TOP = 12;
const TV_ROW_BOTTOM = 24;

/** Where a row sits in the overview, and its focus, so the TV can centre it. */
type RowPlace = { onLayout?: (y: number, h: number) => void; onFocus?: () => void };

function AlbumShelf({ title, albums, width, onLayout, onFocus }: { title: string; albums: MusicAlbumCard[]; width: number } & RowPlace) {
  if (!albums.length) return null;
  return (
    <View style={{ gap: 10 }} onLayout={(e) => onLayout?.(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
      <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 }}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: Platform.isTV ? TV_ROW_TOP : 0, paddingBottom: Platform.isTV ? TV_ROW_BOTTOM : 0, gap: Platform.isTV ? 20 : 12 }}>
        {albums.map((a) => (
          <AlbumTile key={a.id} album={a} width={width} onFocus={onFocus} />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * One search over the library (albums, artists, tracks) and, with Lidarr, over what is not on the
 * server yet: those albums come below with their request button, so finding and asking are one.
 */
function SearchResults({ q, grid, canRequest }: { q: string; grid: Grid; canRequest: boolean }) {
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const r = useQuery({
    queryKey: [serverUrl, 'music', 'search', q],
    queryFn: async () => {
      const [albums, artists, tracks] = await Promise.all([music.albums({ q, limit: 20 }), music.artists({ q, limit: 20 }), music.tracks({ q, limit: 50 })]);
      return { albums: albums.items, artists: artists.items, tracks: tracks.items };
    },
  });
  const elsewhere = canRequest && q.length >= 2 ? (
    <View style={{ paddingHorizontal: 16, gap: 8 }}>
      <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700' }} accessibilityRole="header">{t('musicRequests.notHere')}</Text>
      <Text style={[styles.muted, { fontSize: 13 }]}>{t('musicRequests.notHereHint')}</Text>
      <RequestResults q={q} skipHere />
    </View>
  ) : null;
  // The library answers at once; Lidarr may take a while and shows its own spinner below.
  const library = r.isLoading ? (
    <Loading />
  ) : !r.data ? (
    <ErrorState error={r.error} onRetry={() => void r.refetch()} />
  ) : !r.data.albums.length && !r.data.artists.length && !r.data.tracks.length ? (
    <Text style={[styles.muted, { paddingHorizontal: 16 }]}>{t(elsewhere ? 'music.noLibraryResults' : 'music.noResults')}</Text>
  ) : (
    <>
      <AlbumShelf title={t('music.albums')} albums={r.data.albums} width={grid.shelfWidth} />
      {r.data.artists.length ? (
        <View>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 4 }}>{t('music.artists')}</Text>
          {r.data.artists.map((a) => (
            <ArtistRow key={a.id} artist={a} />
          ))}
        </View>
      ) : null}
      {r.data.tracks.length ? (
        <View>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 4 }}>{t('music.tracks')}</Text>
          {r.data.tracks.map((tr, _i, list) => (
            <TrackRow key={tr.id} track={tr} list={list} showCover />
          ))}
        </View>
      ) : null}
    </>
  );
  return (
    <ScrollView keyboardShouldPersistTaps="handled" onScrollBeginDrag={Keyboard.dismiss} contentContainerStyle={{ paddingVertical: 12, gap: 16 }}>
      {library}
      {elsewhere}
    </ScrollView>
  );
}

/** Favorite albums, artists and tracks of this profile. */
function Favorites({ grid }: { grid: Grid }) {
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const r = useQuery({
    queryKey: [serverUrl, 'music', 'favorites'],
    queryFn: async () => {
      const [albums, artists, tracks] = await Promise.all([music.albums({ favorites: true, limit: 100 }), music.artists({ favorites: true, limit: 100 }), music.tracks({ favorites: true, limit: 200 })]);
      return { albums: albums.items, artists: artists.items, tracks: tracks.items };
    },
  });
  if (r.isLoading) return <Loading />;
  if (!r.data) return <ErrorState error={r.error} onRetry={() => void r.refetch()} />;
  const { albums, artists, tracks } = r.data;
  if (!albums.length && !artists.length && !tracks.length) return <Text style={[styles.muted, { padding: 16 }]}>{t('music.noFavorites')}</Text>;
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: 12, gap: 16 }}>
      <AlbumShelf title={t('music.albums')} albums={albums} width={grid.shelfWidth} />
      {artists.length ? (
        <View>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 4 }}>{t('music.artists')}</Text>
          {artists.map((a) => (
            <ArtistRow key={a.id} artist={a} />
          ))}
        </View>
      ) : null}
      {tracks.length ? (
        <View>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 4 }}>{t('music.tracks')}</Text>
          {tracks.map((tr) => (
            <TrackRow key={tr.id} track={tr} list={tracks} showCover />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

/** Every genre of the music here, most albums first. */
function Genres({ grid }: { grid: Grid }) {
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const q = useQuery({ queryKey: [serverUrl, 'music', 'genres'], queryFn: () => music.genres() });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <FlatList
      key={grid.columns}
      data={q.data.items}
      numColumns={grid.columns}
      keyExtractor={(g) => g.genre}
      renderItem={({ item }) => <GenreTile genre={item} width={grid.itemWidth} />}
      columnWrapperStyle={{ gap: grid.gap }}
      contentContainerStyle={{ padding: 16, gap: grid.gap + 4 }}
      ListEmptyComponent={<Text style={styles.muted}>{t('music.noGenres')}</Text>}
    />
  );
}
