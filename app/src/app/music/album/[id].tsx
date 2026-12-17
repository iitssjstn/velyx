import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cover, MusicMiniBar, RoundButton, TrackRow } from '../../../components/Music';
import { useMusicControls } from '../../../components/MusicPlayer';
import { ErrorState, Loading, styles } from '../../../components/ui';
import { dialog } from '../../../lib/dialog';
import { discGroups, genreHref, genresIn, musicApi, trackTime } from '../../../lib/music';
import { useSession } from '../../../lib/session';
import { colors, radius } from '../../../lib/theme';

/** An album: its cover, Play and Shuffle, the heart, and its tracks per disc. */
export default function Album() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const albumId = Number(id);
  const { api, t, serverUrl } = useSession();
  const music = useMemo(() => musicApi(api), [api]);
  const qc = useQueryClient();
  const controls = useMusicControls();
  const { width } = useWindowDimensions();
  const q = useQuery({ queryKey: [serverUrl, 'music', 'album', albumId], queryFn: () => music.album(albumId), enabled: albumId > 0 });
  const favorite = useMutation({
    mutationFn: (on: boolean) => music.favorite('album', albumId, on),
    onSettled: () => void qc.invalidateQueries({ queryKey: [serverUrl, 'music'] }),
  });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const fav = favorite.isPending ? favorite.variables : a.favorite;
  const groups = discGroups(a.trackList);
  const size = Math.min(260, width - 96);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: '' }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={{ alignItems: 'center', paddingHorizontal: 24, paddingTop: 8, gap: 6 }}>
          <Cover path={a.cover} size={size} />
          <Text style={{ color: colors.ink, fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 10 }}>{a.title}</Text>
          <Text accessibilityRole="link" onPress={() => router.push(`/music/artist/${a.artistId}` as Href)} style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>{a.artist}</Text>
          <Text style={styles.muted}>
            {[a.compilation ? t('music.compilation') : null, a.year, t('music.trackCount', { n: a.tracks }), trackTime(a.durationSec)].filter(Boolean).join(' · ')}
          </Text>
          {genresIn(a.genre).length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 4 }}>
              {genresIn(a.genre).map((g) => (
                <Pressable key={g.genre} accessibilityRole="link" accessibilityLabel={g.name} onPress={() => router.push(genreHref(g.genre) as Href)} style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: pressed ? colors.surface : 'transparent' })}>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{g.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 16 }}>
          <RoundButton icon="shuffle" label={t('music.shuffle')} onPress={() => controls.playList(a.trackList, null, true)} />
          <RoundButton icon="radio" label={t('music.startRadio')} onPress={() => void controls.startRadio({ kind: 'album', id: a.id }).catch(() => undefined)} />
          <RoundButton icon="heart" label={fav ? t('music.unfavorite') : t('music.favorite')} active={fav} onPress={() => favorite.mutate(!fav)} />
          {/* The whole album after the track playing, or at the end of the queue. */}
          <RoundButton
            icon="more-horizontal"
            label={t('music.trackOptions', { title: a.title })}
            onPress={() =>
              dialog.alert(a.title, a.artist, [
                { text: t('music.playNext'), onPress: () => controls.enqueue(a.trackList, true) },
                { text: t('music.addToQueue'), onPress: () => controls.enqueue(a.trackList, false) },
                { text: t('common.cancel'), style: 'cancel' },
              ])
            }
          />
          <RoundButton icon="play" size={60} filled label={t('music.play')} onPress={() => controls.playList(a.trackList, null, false)} />
        </View>
        {groups.map((g) => (
          <View key={g.disc ?? 0}>
            {groups.length > 1 ? <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '700', paddingHorizontal: 16, paddingTop: 12 }}>{t('music.disc', { n: g.disc ?? 1 })}</Text> : null}
            {g.tracks.map((tr) => (
              <TrackRow key={tr.id} track={tr} list={a.trackList} />
            ))}
          </View>
        ))}
      </ScrollView>
      <MusicMiniBar />
    </View>
  );
}
