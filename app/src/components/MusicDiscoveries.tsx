import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, SmallButton } from './Admin';
import { DownloadBar } from './DownloadBar';
import { Cover } from './Music';
import { Loading, styles } from './ui';
import { dialog } from '../lib/dialog';
import { DOWNLOAD_POLL_MS } from '../lib/download';
import { albumLine, discoveryApi, discoveryTitle, roundLine, type DiscoveryState, type MusicDiscovery } from '../lib/musicRequests';
import { errorMessage } from '../lib/connection';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';

const TONE: Record<DiscoveryState, string> = { suggested: colors.muted, sent: colors.muted, available: colors.ok, failed: colors.danger };

/**
 * Music > Requests, for administrators with ListenBrainz's new music on: artists like the ones listened
 * to here that are not on the server yet, with one album each to send to Lidarr (as on the website).
 */
export function MusicDiscoveries() {
  const { api, t, serverUrl } = useSession();
  const lb = useMemo(() => discoveryApi(api), [api]);
  const qc = useQueryClient();
  const key = [serverUrl, 'music', 'discoveries'];
  const list = useQuery({
    queryKey: key,
    queryFn: () => lb.list(),
    refetchInterval: (query) => (query.state.data?.items.some((i) => i.state === 'sent') ? DOWNLOAD_POLL_MS : false),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const failed = (err: unknown) => dialog.alert(t('common.error'), errorMessage(err, t));
  const send = useMutation({
    mutationFn: (d: MusicDiscovery) => lb.send(d.id),
    onSuccess: (d) => {
      dialog.alert('Vidalune', d.state === 'failed' ? (d.error ?? t('musicDiscover.state.failed')) : t('musicDiscover.sent'));
      refresh();
    },
    onError: failed,
  });
  const skip = useMutation({ mutationFn: (d: MusicDiscovery) => lb.dismiss(d.id), onSuccess: refresh, onError: failed });
  const run = useMutation({
    mutationFn: () => lb.run(),
    onSuccess: (r) => {
      dialog.alert('Vidalune', t('musicDiscover.found', { count: r.found }));
      refresh();
    },
    onError: failed,
  });

  if (list.isLoading) return <Loading />;
  const data = list.data;
  if (!data || (!data.active && !data.items.length)) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.title} accessibilityRole="header">{t('musicDiscover.title')}</Text>
      <Text style={[styles.muted, { fontSize: 13 }]}>{data.discover === 'auto' ? t('musicDiscover.auto', { perWeek: data.perWeek, sent: data.sentThisWeek }) : t('musicDiscover.suggest')}</Text>
      {(() => {
        const line = roundLine(data.lastRound);
        return line ? <Text style={[styles.muted, { fontSize: 13 }]}>{t(line.key, line.vars)}</Text> : null;
      })()}
      {data.active ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <SmallButton label={t('musicDiscover.run')} busy={run.isPending} onPress={() => run.mutate()} />
        </View>
      ) : null}
      {data.items.length === 0 ? (
        <Text style={styles.muted}>{t('musicDiscover.none')}</Text>
      ) : (
        data.items.map((d) => {
          const title = discoveryTitle(d);
          return (
            <Card key={d.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Cover path={d.cover} size={52} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ color: colors.ink, fontWeight: '600' }} numberOfLines={1}>{title}</Text>
                  <Text style={[styles.muted, { fontSize: 13 }]} numberOfLines={1}>{albumLine([d.artist, d.year])}</Text>
                  <Text style={{ color: colors.faint, fontSize: 12 }} numberOfLines={1}>{t('musicDiscover.because', { names: d.because })}</Text>
                  <Text style={{ color: TONE[d.state], fontSize: 13 }}>{t(`musicDiscover.state.${d.state}`)}</Text>
                </View>
              </View>
              {d.download && <DownloadBar download={d.download} title={title} />}
              {d.state === 'failed' && d.error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{d.error}</Text> : null}
              {d.state === 'suggested' || d.state === 'failed' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <SmallButton label={t('musicDiscover.send')} filled busy={send.isPending && send.variables?.id === d.id} onPress={() => send.mutate(d)} />
                  <SmallButton label={t('musicDiscover.skip')} busy={skip.isPending && skip.variables?.id === d.id} onPress={() => skip.mutate(d)} />
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </View>
  );
}
