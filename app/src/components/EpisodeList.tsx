import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Artwork } from './media';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { missingRow, seasonLine, type EpisodeFetch, type Pill, type PillTone } from '../lib/episodeList';
import type { SeasonSummary, UpcomingEpisode } from '../lib/types';

/** The colours of the small labels, the same as on the website. */
const TONES: Record<PillTone, { bg: string; ink: string; edge?: string }> = {
  date: { bg: colors.raised, ink: colors.muted },
  soon: { bg: 'rgba(182,156,255,0.15)', ink: colors.accent, edge: 'rgba(182,156,255,0.35)' },
  aired: { bg: 'rgba(242,196,109,0.15)', ink: '#f2c46d' },
  partial: { bg: 'rgba(123,216,143,0.15)', ink: colors.ok },
  fetching: { bg: 'rgba(182,156,255,0.15)', ink: colors.accent },
  muted: { bg: colors.raised, ink: colors.faint },
};

/** A small rounded label: a date, "In 4 days", "Partly available", "Fetching 40%". */
export function PillView({ pill, tv }: { pill: Pill; tv?: boolean }) {
  const tone = TONES[pill.tone];
  return (
    <View style={{ borderRadius: radius.pill, paddingHorizontal: tv ? 12 : 9, paddingVertical: tv ? 4 : 2, backgroundColor: tone.bg, borderWidth: tone.edge ? 1 : 0, borderColor: tone.edge }}>
      <Text numberOfLines={1} style={{ color: tone.ink, fontSize: tv ? 14 : 12, fontWeight: '600' }}>{pill.text}</Text>
    </View>
  );
}

/**
 * Where Sonarr is with the episodes of a season that are not here (fetching, looking, not followed).
 * Asked only when there are such episodes; again every 15 s while one is being fetched.
 */
export function useSeasonFetching(showId: string | number, season: number | null, missing: number) {
  const { api, serverUrl } = useSession();
  const q = useQuery({
    queryKey: [serverUrl, 'show', String(showId), 'season', season, 'fetching'],
    enabled: season !== null && missing > 0,
    queryFn: () => api.get<{ episodes: EpisodeFetch[] }>(`/api/shows/${showId}/seasons/${season}/fetching`),
    refetchInterval: (query) => (query.state.data?.episodes.some((e) => e.state === 'fetching') ? 15_000 : false),
  });
  return (n: number) => q.data?.episodes.find((e) => e.episodeNumber === n);
}

/** "11 episodes · 8 on the server" over a season's episodes, with "Partly available" or "From 5 Jan". */
export function SeasonLine({ season, tv }: { season: SeasonSummary; tv?: boolean }) {
  const { t, language } = useSession();
  const line = seasonLine(season, language, t('show.episodes', { n: season.episodeCount }));
  if (!season.missingCount) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <Text style={{ color: colors.muted, fontSize: tv ? 16 : 14 }}>{line.text}</Text>
      {line.badge && <PillView pill={line.badge} tv={tv} />}
    </View>
  );
}

/**
 * An episode TMDB lists that is not here yet: lighter than the others, with its date, how far off it
 * is and where Sonarr is with it; nothing to play. On a TV the row is drawn by the caller's focus.
 */
export function MissingEpisode({ ep, fetch, thumb, tv, focused }: { ep: UpcomingEpisode; fetch?: EpisodeFetch; thumb: number; tv?: boolean; focused?: boolean }) {
  const { language } = useSession();
  const row = missingRow(ep, fetch, language);
  return (
    <View style={{ flexDirection: 'row', gap: tv ? 20 : 12 }} accessible={!tv} accessibilityLabel={!tv ? [row.title, ...row.pills.map((p) => p.text), row.state?.text].filter(Boolean).join(', ') : undefined}>
      {ep.stillPath ? (
        <Artwork path={ep.stillPath} size="w500" style={{ width: thumb, height: thumb * 0.5625, borderRadius: radius.sm, opacity: 0.5 }} />
      ) : (
        <View style={{ width: thumb, height: thumb * 0.5625, borderRadius: radius.sm, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.faint, fontSize: tv ? 13 : 11 }}>{row.noPicture}</Text>
        </View>
      )}
      <View style={{ flex: 1, gap: tv ? 8 : 5 }}>
        <Text numberOfLines={2} style={{ color: focused ? colors.ink : colors.muted, fontSize: tv ? 17 : 15, fontWeight: '600' }}>{row.title}</Text>
        {(row.pills.length > 0 || row.state) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {row.pills.map((p) => <PillView key={p.text} pill={p} tv={tv} />)}
            {row.state && <PillView pill={row.state} tv={tv} />}
          </View>
        )}
        <Text numberOfLines={tv ? 2 : 3} style={{ color: colors.faint, fontSize: tv ? 15 : 13, lineHeight: tv ? 21 : 18 }}>{row.overview}</Text>
      </View>
    </View>
  );
}
