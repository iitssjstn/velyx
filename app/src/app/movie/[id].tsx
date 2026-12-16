import { RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Toggle } from '../../components/actions';
import { TrailerButton } from '../../components/TrailerButton';
import { AdminTitleMenu } from '../../components/AdminTitleMenu';
import { useFreshMetadata } from '../../components/useFreshMetadata';
import { Artwork, useWide } from '../../components/media';
import { CastRow } from '../../components/CastRow';
import { DetailSkeleton } from '../../components/Skeleton';
import { DownloadBar, useTitleDownload } from '../../components/DownloadBar';
import { TV } from '../../components/screen';
import { TvAbout, TvDetail } from '../../components/TvDetail';
import { ageLabel, videoLabel } from '../../lib/tvDetail';
import { Button, ErrorState, FactParts, ProgressLine, styles, type FactPart } from '../../components/ui';
import { formatClock, formatRuntime, progressFraction } from '../../lib/format';
import { savedRequest, watchedRequest } from '../../lib/lists';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';
import { noReadableFile } from '../../lib/playback';
import type { MovieDetail } from '../../lib/types';
import { resumeHref } from '../../lib/resume';

export default function Movie() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, t, serverUrl } = useSession();
  const wide = useWide();
  const { width } = useWindowDimensions();
  const q = useQuery({ queryKey: [serverUrl, 'movie', id], queryFn: () => api.get<MovieDetail>(`/api/movies/${id}`) });
  useFreshMetadata('movie', id, (newId) => router.replace(`/movie/${newId}`));
  const fetching = useTitleDownload('movie', q.data?.tmdbId);
  if (q.isLoading) return <DetailSkeleton wide={wide} kind="movie" id={id} />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data;
  const facts: FactPart[] = [m.year, ageLabel(m.minAge), formatRuntime(m.runtime), m.rating ? { rating: m.rating } : null, videoLabel(m.files[0])];
  const resume = m.progress && !m.progress.completed && m.progress.positionSec > 0 ? m.progress : null;

  const play = noReadableFile(m.files) ? (
    <View style={{ gap: 10 }}>
      <Text style={styles.error} accessibilityRole="alert">{t('detail.unreadableFile')}</Text>
      <View style={{ flexDirection: 'row' }}>
        <TrailerButton type="movie" id={m.id} />
      </View>
    </View>
  ) : m.files.length ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      <Button label={resume ? t('player.resume', { time: formatClock(resume.positionSec) }) : t('player.play')} onPress={() => router.push(resume ? resumeHref('movie', m.id) : `/play/movie/${m.id}`)} />
      {resume && <Button label={t('player.fromStart')} variant="ghost" onPress={() => router.push(`/play/movie/${m.id}?t=0`)} />}
      <TrailerButton type="movie" id={m.id} />
    </View>
  ) : (
    <View style={{ flexDirection: 'row' }}>
      <TrailerButton type="movie" id={m.id} />
    </View>
  );
  const toggles = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Toggle active={m.watchlist} icon="bookmark" text={t('actions.watchlist')} label={t('actions.addWatchlist')} activeLabel={t('actions.removeWatchlist')} request={(on) => savedRequest('watchlist', 'movie', m.id, on)} />
      <Toggle active={m.favorite} icon="heart" text={t('actions.favorite')} label={t('actions.addFavorite')} activeLabel={t('actions.removeFavorite')} request={(on) => savedRequest('favorites', 'movie', m.id, on)} />
      <Toggle active={Boolean(m.progress?.completed)} icon="check" text={t('actions.watched')} label={t('actions.markWatched')} activeLabel={t('actions.markUnwatched')} request={(on) => watchedRequest({ movieId: m.id }, on)} />
      <AdminTitleMenu type="movie" id={m.id} title={m.title} year={m.year} match={m.match} collections={m.collections} />
    </View>
  );
  const heading = (
    <View style={{ gap: 4 }}>
      <Text style={styles.title} accessibilityRole="header">{m.title}</Text>
      {facts.some(Boolean) ? <Text style={styles.muted}><FactParts parts={facts} /></Text> : null}
      {m.genres.length ? <Text style={styles.muted}>{m.genres.map((g) => g.name).join(', ')}</Text> : null}
    </View>
  );
  const progress = (resume || fetching) && (
    <View style={{ gap: 12, maxWidth: 480 }}>
      {resume && (
        <View style={{ gap: 6 }}>
          <ProgressLine fraction={progressFraction(resume)} />
          <Text style={styles.muted}>
            {formatClock(resume.positionSec)} / {formatClock(resume.durationSec)}
          </Text>
        </View>
      )}
      {fetching && <DownloadBar download={fetching} title={m.title} />}
    </View>
  );
  const about = (
    <>
      {m.tagline ? <Text style={[styles.body, { fontStyle: 'italic', color: colors.muted }]}>{m.tagline}</Text> : null}
      {m.overview ? <Text style={styles.body}>{m.overview}</Text> : null}
      {m.director ? (
        <Text style={styles.muted}>
          {t('detail.director')}: <Text style={{ color: colors.ink }}>{m.director}</Text>
        </Text>
      ) : null}
    </>
  );

  if (TV)
    return (
      <>
        <Stack.Screen options={{ title: m.title, headerShown: false }} />
        <TvDetail
          backdrop={m.backdropPath ?? m.posterPath}
          title={m.title}
          year={m.year}
          facts={[ageLabel(m.minAge), formatRuntime(m.runtime), m.rating ? { rating: m.rating } : null, videoLabel(m.files[0]), m.genres.map((g) => g.name).join(', ')]}
          overview={m.overview}
          above={progress}
          below={<TvAbout detail={m} overview={m.overview} tagline={m.tagline} cast={m.cast} />}
        >
          {play}
          {toggles}
        </TvDetail>
      </>
    );

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.accent} colors={[colors.accent]} />}
    >
      <Stack.Screen options={{ title: m.title }} />
      {/* On a tablet the backdrop is a band, not a full 16:9 picture that pushes everything down. */}
      <Artwork path={m.backdropPath} size="w1280" style={{ width: '100%', height: wide ? Math.min(360, width * 0.3) : width * 0.5625 }} />
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 24, padding: 24 }}>
          <Artwork path={m.posterPath} size="w500" label={m.title} style={{ width: 200, height: 300, borderRadius: radius.lg, marginTop: -96 }} />
          <View style={{ flex: 1, gap: 16, maxWidth: 760 }}>
            {heading}
            {progress}
            {play}
            {toggles}
            {about}
          </View>
        </View>
      ) : (
        <View style={{ padding: 16, gap: 14 }}>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Artwork path={m.posterPath} size="w342" label={m.title} style={{ width: 96, height: 144, borderRadius: radius.md, marginTop: -64 }} />
            <View style={{ flex: 1 }}>{heading}</View>
          </View>
          {progress}
          {play}
          {toggles}
          {about}
        </View>
      )}
      <CastRow cast={m.cast} wide={wide} />
    </ScrollView>
  );
}
