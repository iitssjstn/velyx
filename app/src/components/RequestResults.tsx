import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SmallButton, useAdminAction } from './Admin';
import { Cover } from './Music';
import { ErrorState, Loading, styles } from './ui';
import { dialog } from '../lib/dialog';
import { albumLine, markAsked, musicRequestsApi, notOnServer, resultMark, stateKey, type MusicRequestResult, type ResultMark } from '../lib/musicRequests';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';

/** Where a search result stands, in the place of the request button. */
function ResultBadge({ mark }: { mark: NonNullable<ResultMark> }) {
  const { t } = useSession();
  const done = mark.kind === 'here' || (mark.kind === 'request' && mark.state === 'available') || (mark.kind === 'lidarr' && mark.has === 'available');
  const fetching = (mark.kind === 'request' && mark.state === 'approved') || (mark.kind === 'lidarr' && mark.has === 'fetching');
  const label = mark.kind === 'here' ? t('musicRequests.state.available') : mark.kind === 'request' ? t(stateKey(mark.state)) : t(`musicRequests.lidarr.${mark.has}`);
  const tint = done ? colors.ok : colors.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: done ? colors.ok : colors.line, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6, flexShrink: 0, maxWidth: 160 }}>
      <Feather name={done ? 'check' : fetching ? 'download' : 'clock'} size={14} color={tint} />
      <Text style={{ color: tint, fontSize: 12 }} numberOfLines={2}>{label}</Text>
    </View>
  );
}

/**
 * Albums Lidarr finds for a search, each with a button to ask for it (or where it stands). Used by
 * Music → Requests and by the search at the top of Music, as on the website. `skipHere` leaves out
 * what is on the server already (the library results above show it).
 */
export function RequestResults({ q, skipHere = false }: { q: string; skipHere?: boolean }) {
  const { api, t, serverUrl } = useSession();
  const requests = useMemo(() => musicRequestsApi(api), [api]);
  const qc = useQueryClient();
  const search = useQuery({ queryKey: [serverUrl, 'music', 'requests', 'search', q], queryFn: () => requests.search(q), enabled: q.length >= 2 });
  const ask = useAdminAction(
    (r: MusicRequestResult) =>
      requests
        .ask(r.mbid)
        .then((made) => {
          // The button turns into the request's state at once, before the search comes back.
          qc.setQueryData<{ results: MusicRequestResult[] }>([serverUrl, 'music', 'requests', 'search', q], (old) => (old ? { results: markAsked(old.results, r.mbid, made.state) } : old));
          if (made.state === 'failed') dialog.alert(t('common.error'), made.error ?? t('musicRequests.state.failed'));
          else dialog.alert('Vidalune', t(made.state === 'waiting' ? 'musicRequests.waitingHint' : made.state === 'approved' ? 'musicRequests.sentInstant' : 'musicRequests.sent'));
        })
        // Also after an error: a request that went through slowly, or one made elsewhere, shows its state.
        .catch((err: unknown) => {
          void qc.invalidateQueries({ queryKey: [serverUrl, 'music', 'requests'] });
          throw err;
        }),
    [[serverUrl, 'music', 'requests']],
  );

  if (q.length < 2) return null;
  if (search.isLoading) return <Loading />;
  if (!search.data) return <ErrorState error={search.error} onRetry={() => void search.refetch()} />;
  const results = skipHere ? notOnServer(search.data.results) : search.data.results;
  if (results.length === 0) return <Text style={styles.muted}>{t('musicRequests.noResults')}</Text>;
  return (
    <View style={{ gap: 8 }}>
      {results.map((r) => (
        <View key={r.mbid} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.md, padding: 10 }}>
          <Cover path={r.cover} size={52} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.ink, fontWeight: '600' }} numberOfLines={1}>{r.title}</Text>
            <Text style={[styles.muted, { fontSize: 13 }]} numberOfLines={1}>{albumLine([r.artist, r.year, r.type])}</Text>
          </View>
          {(() => {
            const mark = resultMark(r);
            return mark ? <ResultBadge mark={mark} /> : <SmallButton label={t('musicRequests.ask')} filled busy={ask.isPending && ask.variables?.mbid === r.mbid} onPress={() => ask.mutate(r)} />;
          })()}
        </View>
      ))}
    </View>
  );
}
