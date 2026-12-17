import { useMemo } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlbumTile, Cover, MusicMiniBar, RoundButton } from '../../../components/Music';
import { useMusicControls } from '../../../components/MusicPlayer';
import { ErrorState, Loading, styles } from '../../../components/ui';
import { albumGrid, musicApi } from '../../../lib/music';
import { useSession } from '../../../lib/session';
import { colors } from '../../../lib/theme';

/** A genre: its albums, and its radio to play (the genre's music in a fitting order). */
export default function Genre() {
  const { genre: param } = useLocalSearchParams<{ genre: string }>();
  const name = param ?? '';
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const controls = useMusicControls();
  const grid = albumGrid(useWindowDimensions().width);
  const q = useQuery({ queryKey: [serverUrl, 'music', 'genre', name], queryFn: () => music.genre(name), enabled: !!name });
  const albums = useQuery({ queryKey: [serverUrl, 'music', 'albums', 'genre', name], queryFn: () => music.albums({ genre: name, sort: 'artist', limit: 500 }), enabled: !!name });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const g = q.data;
  const radio = () => void controls.startRadio({ kind: 'genre', genre: g.genre }).catch(() => undefined);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24, gap: 18 }}>
        <View style={{ alignItems: 'center', paddingTop: 8, gap: 6, paddingHorizontal: 24 }}>
          <Cover path={g.cover} size={150} />
          <Text style={{ color: colors.faint, fontSize: 12, fontWeight: '600', marginTop: 8 }}>{t('music.genre')}</Text>
          <Text style={{ color: colors.ink, fontSize: 24, fontWeight: '800', textAlign: 'center' }}>{g.name}</Text>
          <Text style={styles.muted}>{t('music.albumCount', { n: g.albums })} · {t('music.trackCount', { n: g.tracks })}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}>
            <RoundButton icon="radio" label={t('music.radioGenre', { name: g.name })} onPress={radio} />
            <RoundButton icon="play" size={60} filled label={t('music.play')} onPress={radio} />
          </View>
        </View>
        <View style={{ gap: 10 }}>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: 16 }}>{t('music.albums')}</Text>
          {albums.isLoading ? (
            <Loading />
          ) : !albums.data ? (
            <ErrorState error={albums.error} onRetry={() => void albums.refetch()} />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: grid.gap, rowGap: grid.gap + 4, paddingHorizontal: 16 }}>
              {albums.data.items.map((al) => (
                <AlbumTile key={al.id} album={al} width={grid.itemWidth} />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      <MusicMiniBar />
    </View>
  );
}
