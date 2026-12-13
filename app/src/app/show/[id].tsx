import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Toggle } from '../../components/actions';
import { SeasonPicker } from '../../components/SeasonPicker';
import { DownloadBar, useTitleDownload } from '../../components/DownloadBar';
import { TrailerButton } from '../../components/TrailerButton';
import { AdminTitleMenu } from '../../components/AdminTitleMenu';
import { useFreshMetadata } from '../../components/useFreshMetadata';
import { Artwork, useWide } from '../../components/media';
import { Block, DetailSkeleton } from '../../components/Skeleton';
import { TV } from '../../components/screen';
import { CastRow } from '../../components/CastRow';
import { TvAbout, TvDetail, TvEpisodeList, TvSeasonTabs } from '../../components/TvDetail';
import { MissingEpisode, PillView, SeasonLine, useSeasonFetching } from '../../components/EpisodeList';
import { nextEpisodeLine, seasonsHere } from '../../lib/episodeList';
import { airText, seasonBadge } from '../../lib/airing';
import { ageLabel, factLine } from '../../lib/tvDetail';
import { savedRequest, watchedRequest } from '../../lib/lists';
import { errorMessage } from '../../lib/connection';
import type { SeerrDetails } from '../../lib/discover';
import { Button, ErrorState, FocusPressable, ProgressLine, styles } from '../../components/ui';
import { episodeCode, formatRuntime, progressFraction } from '../../lib/format';
import { useSession } from '../../lib/session';
import { nextAirDay } from '../../lib/nextAir';
import { colors, radius } from '../../lib/theme';
import type { SeasonDetail, ShowDetail } from '../../lib/types';
import { dialog } from '../../lib/dialog';
import { episodeTarget } from '../../lib/episodeOpen';
import { seriesAction } from '../../lib/series';

export default function Show() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, t, serverUrl, language } = useSession();
  const wide = useWide();
  const { width } = useWindowDimensions();
  const q = useQuery({ queryKey: [serverUrl, 'show', id], queryFn: () => api.get<ShowDetail>(`/api/shows/${id}`) });
  // With Seerr: the seasons that are not here yet are requested from the show's own screen, in the
  // same season picker as on a request screen. What Seerr knows of the show is asked when it opens.
  const qc = useQueryClient();
  const seerr = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  // The button only while seasons are left to request (all here or requested: none).
  const tmdbId = q.data?.tmdbId ?? null;
  const fetching = useTitleDownload('tv', tmdbId);
  const openSeasons = useQuery({ queryKey: [serverUrl, 'seerr', 'open', tmdbId], queryFn: () => api.get<{ open: boolean }>(`/api/seerr/tv/${tmdbId}/open`), enabled: !!seerr.data?.enabled && tmdbId !== null });
  const [asking, setAsking] = useState<SeerrDetails | null>(null);
  const [loadingSeasons, setLoadingSeasons] = useState(false);
  const askSeasons = async (tmdbId: number) => {
    setLoadingSeasons(true);
    try {
      setAsking(await qc.fetchQuery({ queryKey: [serverUrl, 'seerr', 'tv', String(tmdbId)], queryFn: () => api.get<SeerrDetails>(`/api/seerr/tv/${tmdbId}`), staleTime: 0 }));
    } catch (err) {
      dialog.alert(t('common.error'), errorMessage(err, t));
    } finally {
      setLoadingSeasons(false);
    }
  };
  useFreshMetadata('show', id, (newId) => router.replace(`/show/${newId}`));
  const [picked, setPicked] = useState<number | null>(null);
  const s = q.data;
  // The season you are in opens first (specials last), like on the website.
  const seasons = s ? [...s.seasons].sort((a, b) => (a.seasonNumber === 0 ? 1 : b.seasonNumber === 0 ? -1 : a.seasonNumber - b.seasonNumber)) : [];
  const current = picked ?? s?.upNext?.seasonNumber ?? seasons[0]?.seasonNumber ?? null;
  const season = useQuery({
    queryKey: [serverUrl, 'show', id, 'season', current],
    enabled: current !== null,
    queryFn: () => api.get<SeasonDetail>(`/api/shows/${id}/seasons/${current}`),
  });
  const currentSeason = seasons.find((x) => x.seasonNumber === current) ?? null;
  const upcoming = season.data?.upcoming ?? [];
  const fetchOf = useSeasonFetching(id, current, upcoming.length);
  if (q.isLoading) return <DetailSkeleton wide={wide} kind="show" id={id} />;
  if (!s) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const regular = s.seasons.filter((x) => x.seasonNumber > 0).length || s.seasons.length;
  const airDay = nextAirDay(s.nextAirDate, language);
  // The next episode by name with when it airs (same as the website); else only the day.
  const next = nextEpisodeLine(s.nextEpisode, language);
  const airs = next ? `${next.lead}: ${next.episode}${next.when ? ` · ${next.when}` : ''}` : airDay ? t('library.nextAirs', { day: airDay }) : null;
  const facts = [s.year, ageLabel(s.minAge), s.network, regular === 1 ? t('show.season') : t('show.seasons', { n: regular }), t('show.episodes', { n: s.episodeCount })].filter(Boolean).join(' · ');
  const heading = (
    <View style={{ gap: 4 }}>
      <Text style={styles.title} accessibilityRole="header">{s.title}</Text>
      <Text style={styles.muted}>{facts}</Text>
      {next ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 }}>
          <Text style={[styles.muted, { fontSize: 13 }]}>
            {next.lead}: <Text style={{ color: colors.ink, fontWeight: '600' }}>{next.episode}</Text>
          </Text>
          {next.when ? <PillView pill={{ text: next.when, tone: 'soon' }} /> : null}
        </View>
      ) : airs ? (
        <Text style={[styles.muted, { fontSize: 13 }]}>{airs}</Text>
      ) : null}
      {s.watchedCount > 0 && <Text style={styles.muted}>{t('show.watched', { watched: s.watchedCount, total: s.episodeCount })}</Text>}
    </View>
  );
  const action = seriesAction(s, t);
  const continueButton = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {action && <Button label={action.label} onPress={() => router.push(action.href)} />}
      {action?.startOverHref && <Button label={t('player.fromStart')} variant="ghost" onPress={() => router.push(action.startOverHref!)} />}
      <TrailerButton type="show" id={s.id} />
      {seerr.data?.enabled && s.tmdbId && openSeasons.data?.open ? <Button label={t('show.requestSeasons')} variant="ghost" busy={loadingSeasons} onPress={() => void askSeasons(s.tmdbId!)} /> : null}
    </View>
  );
  const download = fetching && <DownloadBar download={fetching} title={s.title} />;
  const toggles = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Toggle active={s.watchlist} icon="bookmark" text={t('actions.watchlist')} label={t('actions.addWatchlist')} activeLabel={t('actions.removeWatchlist')} request={(on) => savedRequest('watchlist', 'show', s.id, on)} />
      <Toggle active={s.favorite} icon="heart" text={t('actions.favorite')} label={t('actions.addFavorite')} activeLabel={t('actions.removeFavorite')} request={(on) => savedRequest('favorites', 'show', s.id, on)} />
      <Toggle
        active={s.episodeCount > 0 && s.watchedCount >= s.episodeCount}
        icon="check"
        text={t('actions.watched')}
        label={t('actions.showWatched')}
        activeLabel={t('actions.showUnwatched')}
        request={(on) => watchedRequest({ showId: s.id }, on)}
      />
      <AdminTitleMenu type="show" id={s.id} title={s.title} year={s.year} match={s.match} collections={s.collections} seasons={seasonsHere(seasons)} />
    </View>
  );
  const picker = asking && <SeasonPicker details={asking} visible onClose={() => setAsking(null)} onRequested={(title) => dialog.alert('Vidalune', t('request.requested', { title }))} />;
  if (TV)
    return (
      <>
        <Stack.Screen options={{ title: s.title, headerShown: false }} />
        {picker}
        <TvDetail
          backdrop={s.backdropPath ?? s.posterPath}
          title={s.title}
          year={s.year}
          facts={factLine([ageLabel(s.minAge), s.network, regular === 1 ? t('show.season') : t('show.seasons', { n: regular }), t('show.episodes', { n: s.episodeCount })])}
          note={airs}
          overview={s.overview}
          above={download}
          below={
            <View style={{ gap: 4 }}>
              <TvSeasonTabs seasons={seasons} current={current} onPick={setPicked} />
              {currentSeason?.missingCount ? (
                <View style={{ paddingHorizontal: 48, paddingTop: 6 }}>
                  <SeasonLine season={currentSeason} tv />
                </View>
              ) : null}
              {season.data && (
                <TvEpisodeList
                  episodes={season.data.episodes}
                  upcoming={upcoming}
                  fetch={fetchOf}
                  label={(e) => `${episodeCode(e.seasonNumber, e.episodeNumber)}${e.title ? ` ${e.title}` : ''}`}
                />
              )}
              <TvAbout detail={s} overview={s.overview} cast={s.cast ?? []} />
            </View>
          }
        >
          {continueButton}
          {toggles}
        </TvDetail>
      </>
    );
  const thumb = wide ? 200 : 140;
  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching || season.isRefetching} onRefresh={() => void Promise.all([q.refetch(), season.refetch()])} tintColor={colors.accent} colors={[colors.accent]} />}
    >
      <Stack.Screen options={{ title: s.title }} />
      {picker}
      <Artwork path={s.backdropPath} size="w1280" style={{ width: '100%', height: wide ? Math.min(360, width * 0.3) : width * 0.5625 }} />
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 24, padding: 24 }}>
          <Artwork path={s.posterPath} size="w500" label={s.title} style={{ width: 200, height: 300, borderRadius: radius.lg, marginTop: -96 }} />
          <View style={{ flex: 1, gap: 16, maxWidth: 760 }}>
            {heading}
            {download}
            {continueButton}
            {toggles}
            {s.overview ? <Text style={styles.body}>{s.overview}</Text> : null}
          </View>
        </View>
      ) : (
        <View style={{ padding: 16, gap: 14 }}>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Artwork path={s.posterPath} size="w342" label={s.title} style={{ width: 96, height: 144, borderRadius: radius.md, marginTop: -64 }} />
            <View style={{ flex: 1 }}>{heading}</View>
          </View>
          {download}
          {continueButton}
          {toggles}
          {s.overview ? <Text style={styles.body}>{s.overview}</Text> : null}
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: wide ? 24 : 16, gap: 8 }} accessibilityRole="tablist">
        {seasons.map((x) => (
          <FocusPressable
            key={x.seasonNumber}
            accessibilityRole="tab"
            accessibilityState={{ selected: x.seasonNumber === current }}
            onPress={() => setPicked(x.seasonNumber)}
            style={{ paddingHorizontal: 14, height: 36, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: x.seasonNumber === current ? colors.accent : colors.raised }}
          >
            <Text style={{ color: x.seasonNumber === current ? colors.accentInk : colors.ink, fontWeight: '600' }}>
              {x.name}
              {/* An announced season says when it starts, as on the website. */}
              {x.announced && seasonBadge(x, language) ? <Text style={{ fontWeight: '400' }}>{` · ${seasonBadge(x, language)!.text}`}</Text> : null}
            </Text>
          </FocusPressable>
        ))}
      </ScrollView>
      <View style={{ padding: wide ? 24 : 16, gap: 16, maxWidth: 1000 }}>
        {currentSeason && <SeasonLine season={currentSeason} />}
        {currentSeason && currentSeason.id !== null && (
          <View style={{ flexDirection: 'row' }}>
            <Toggle
              active={currentSeason.episodeCount > 0 && currentSeason.watchedCount >= currentSeason.episodeCount}
              icon="check"
              text={t('actions.watched')}
              label={t('actions.seasonWatched')}
              activeLabel={t('actions.seasonUnwatched')}
              request={(on) => watchedRequest({ seasonId: currentSeason.id! }, on)}
            />
          </View>
        )}
        {season.isLoading &&
          [0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
              <Block width={thumb} height={thumb * 0.5625} round={radius.sm} />
              <View style={{ flex: 1, gap: 8 }}>
                <Block width="60%" height={14} round={4} />
                <Block width="30%" height={12} round={4} />
              </View>
            </View>
          ))}
        {season.data?.episodes.map((e) => (
          <FocusPressable
            key={e.id}
            accessibilityRole="button"
            accessibilityLabel={`${t('player.play')} ${episodeCode(e.seasonNumber, e.episodeNumber)}${e.title ? ` ${e.title}` : ''}`}
            // A watched episode starts over; one in progress resumes.
            onPress={() => {
              const to = episodeTarget(e);
              if (to) router.push(to);
              else dialog.alert(t('detail.unreadableShort'), t('detail.unreadableFile'));
            }}
            style={({ pressed }) => ({ flexDirection: 'row', gap: 12, opacity: pressed ? 0.7 : 1 })}
          >
            <View style={{ width: thumb }}>
              <Artwork path={e.stillPath} size="w500" label={episodeCode(e.seasonNumber, e.episodeNumber)} style={{ width: thumb, height: thumb * 0.5625, borderRadius: radius.sm }} />
              {e.progress && !e.progress.completed ? (
                <View style={{ marginTop: 3 }}>
                  <ProgressLine fraction={progressFraction(e.progress)} />
                </View>
              ) : null}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: colors.ink, fontWeight: '600' }} numberOfLines={2}>
                {episodeCode(e.seasonNumber, e.episodeNumber)}
                {e.title ? ` · ${e.title}` : ''}
              </Text>
              <Text style={styles.muted}>
                {formatRuntime(e.runtime ?? (e.durationSec ? Math.round(e.durationSec / 60) : null))}
              </Text>
              {e.unreadable ? <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>{t('detail.unreadableShort')}</Text> : null}
              {e.overview ? <Text style={styles.muted} numberOfLines={2}>{e.overview}</Text> : null}
            </View>
            <View style={{ justifyContent: 'center' }}>
              <Toggle
                compact
                active={Boolean(e.progress?.completed)}
                icon="check"
                label={t('actions.episodeWatched', { code: episodeCode(e.seasonNumber, e.episodeNumber) })}
                activeLabel={t('actions.episodeUnwatched', { code: episodeCode(e.seasonNumber, e.episodeNumber) })}
                request={(on) => watchedRequest({ episodeId: e.id }, on)}
              />
            </View>
          </FocusPressable>
        ))}
        {upcoming.length > 0 && (
          <View style={{ gap: 14, marginTop: 8 }}>
            <Text style={{ color: colors.ink, fontSize: 17, fontWeight: '700' }} accessibilityRole="header">{airText(language).notYet}</Text>
            {upcoming.map((ep) => <MissingEpisode key={ep.episodeNumber} ep={ep} fetch={fetchOf(ep.episodeNumber)} thumb={thumb} />)}
          </View>
        )}
      </View>
      {/* The cast always at the bottom, under the episodes (the owner's choice, as on the TV). */}
      <CastRow cast={s.cast ?? []} wide={wide} />
    </ScrollView>
  );
}
