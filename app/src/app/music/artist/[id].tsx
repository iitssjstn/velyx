import { useMemo } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlbumTile, Cover, MusicMiniBar, RoundButton, TrackRow } from '../../../components/Music';
import { useMusicControls } from '../../../components/MusicPlayer';
import { ErrorState, Loading, styles } from '../../../components/ui';
import { albumGrid, musicApi, type MusicAlbumCard } from '../../../lib/music';
import { useSession } from '../../../lib/session';
import { colors } from '../../../lib/theme';

/** An artist: most played tracks, their albums, and where they appear on others. */
export default function Artist() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const artistId = Number(id);
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const qc = useQueryClient();
  const controls = useMusicControls();
  const grid = albumGrid(useWindowDimensions().width);
  const q = useQuery({ queryKey: [serverUrl, 'music', 'artist', artistId], queryFn: () => music.artist(artistId), enabled: artistId > 0 });
  const favorite = useMutation({
    mutationFn: (on: boolean) => music.favorite('artist', artistId, on),
    onSettled: () => void qc.invalidateQueries({ queryKey: [serverUrl, 'music'] }),
  });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const fav = favorite.isPending ? favorite.variables : a.favorite;
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24, gap: 18 }}>
        <View style={{ alignItems: 'center', paddingTop: 8, gap: 8 }}>
          <Cover path={a.cover} size={150} round />
          <Text style={{ color: colors.ink, fontSize: 24, fontWeight: '800', textAlign: 'center', paddingHorizontal: 24 }}>{a.name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {a.topTracks.length ? <RoundButton icon="shuffle" label={t('music.shuffle')} onPress={() => controls.playList(a.topTracks, null, true)} /> : null}
            <RoundButton icon="radio" label={t('music.startRadio')} onPress={() => void controls.startRadio({ kind: 'artist', id: a.id }).catch(() => undefined)} />
            <RoundButton icon="heart" label={fav ? t('music.unfavorite') : t('music.favorite')} active={fav} onPress={() => favorite.mutate(!fav)} />
            {a.topTracks.length ? <RoundButton icon="play" size={60} filled label={t('music.play')} onPress={() => controls.playList(a.topTracks, null, false)} /> : null}
          </View>
        </View>
        {a.topTracks.length ? (
          <View>
            <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16, marginBottom: 4 }}>{t('music.topTracks')}</Text>
            {a.topTracks.map((tr, i) => (
              <TrackRow key={tr.id} track={tr} list={a.topTracks} number={i + 1} />
            ))}
          </View>
        ) : null}
        <AlbumGrid title={t('music.albums')} albums={a.albums} grid={grid} />
        <AlbumGrid title={t('music.appearsOn')} albums={a.appearsOn} grid={grid} />
      </ScrollView>
      <MusicMiniBar />
    </View>
  );
}

function AlbumGrid({ title, albums, grid }: { title: string; albums: MusicAlbumCard[]; grid: ReturnType<typeof albumGrid> }) {
  if (!albums.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: grid.gap, rowGap: grid.gap + 4, paddingHorizontal: 16 }}>
        {albums.map((al) => (
          <AlbumTile key={al.id} album={al} width={grid.itemWidth} />
        ))}
      </View>
    </View>
  );
}
