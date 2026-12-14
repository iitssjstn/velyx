import { useMemo, useState } from 'react';
import { Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, SmallButton, useAdminAction } from '../../components/Admin';
import { DownloadBar } from '../../components/DownloadBar';
import { Cover, MusicMiniBar } from '../../components/Music';
import { Button, ErrorState, Field, Loading, styles } from '../../components/ui';
import { useDebounced } from '../../components/useDebounced';
import { dialog } from '../../lib/dialog';
import { DOWNLOAD_POLL_MS } from '../../lib/download';
import { albumLine, markAsked, musicRequestsApi, requestTone, resultMark, stateKey, stillOpen, type MusicRequest, type MusicRequestResult, type MusicRequestState, type ResultMark } from '../../lib/musicRequests';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';

const TONE = { ok: colors.ok, muted: colors.muted, warn: colors.danger } as const;

function StateText({ state }: { state: MusicRequestState }) {
  const { t } = useSession();
  return <Text style={{ color: TONE[requestTone(state)], fontSize: 13 }}>{t(stateKey(state))}</Text>;
}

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

/** Music → Requests on a phone or tablet: find an album through Lidarr and ask for it, as on the website. */
export default function MusicRequests() {
  const { api, t, serverUrl, user } = useSession();
  const admin = user?.role === 'admin';
  const requests = useMemo(() => musicRequestsApi(api), [api]);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 350);
  const status = useQuery({ queryKey: [serverUrl, 'music', 'requests', 'status'], queryFn: () => requests.status() });
  const search = useQuery({ queryKey: [serverUrl, 'music', 'requests', 'search', q], queryFn: () => requests.search(q), enabled: q.length >= 2 && !!status.data?.enabled });
  const list = useQuery({
    queryKey: [serverUrl, 'music', 'requests', 'list'],
    queryFn: () => requests.list(),
    enabled: !!status.data?.enabled,
    refetchInterval: (query) => (stillOpen(query.state.data?.items ?? []) ? DOWNLOAD_POLL_MS : false),
  });
  const keys = [[serverUrl, 'music', 'requests']];
  const qc = useQueryClient();
  const ask = useAdminAction(
    (r: MusicRequestResult) =>
      requests
        .ask(r.mbid)
        .then((made) => {
          // The button turns into the request's state at once, before the search comes back.
          qc.setQueryData<{ results: MusicRequestResult[] }>([serverUrl, 'music', 'requests', 'search', q], (old) => (old ? { results: markAsked(old.results, r.mbid, made.state) } : old));
          if (made.state === 'failed') dialog.alert(t('common.error'), made.error ?? t('musicRequests.state.failed'));
          else dialog.alert('Vidalune', t(made.state === 'approved' ? 'musicRequests.sentInstant' : 'musicRequests.sent'));
        })
        // Also after an error: a request that went through slowly, or one made elsewhere, shows its state.
        .catch((err: unknown) => {
          void qc.invalidateQueries({ queryKey: [serverUrl, 'music', 'requests'] });
          throw err;
        }),
    keys,
  );
  const act = useAdminAction(
    ({ r, action, reason }: { r: MusicRequest; action: 'approve' | 'decline' | 'cancel'; reason?: string }) =>
      action === 'cancel' ? requests.cancel(r.id) : action === 'approve' ? requests.approve(r.id).then((sent) => { if (sent.state === 'failed') dialog.alert(t('common.error'), sent.error ?? t('musicRequests.state.failed')); }) : requests.decline(r.id, reason ?? ''),
    keys,
  );
  const [declining, setDeclining] = useState<MusicRequest | null>(null);
  const [reason, setReason] = useState('');

  if (status.isLoading) return <Loading />;
  if (!status.data) return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: t('musicRequests.title') }} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 16 }}>
          <Feather name="search" size={17} color={colors.muted} />
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('musicRequests.search')}
            placeholderTextColor={colors.faint}
            accessibilityLabel={t('musicRequests.search')}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={{ flex: 1, color: colors.ink, fontSize: 15 }}
          />
        </View>
        <Text style={[styles.muted, { fontSize: 13 }]}>{t(status.data.instant ? 'musicRequests.instantHint' : 'musicRequests.approvalHint')}</Text>
        {text.trim().length === 1 && <Text style={[styles.muted, { fontSize: 13 }]}>{t('musicRequests.searchHint')}</Text>}
        {q.length >= 2 &&
          (search.isLoading ? (
            <Loading />
          ) : !search.data ? (
            <ErrorState error={search.error} onRetry={() => void search.refetch()} />
          ) : search.data.results.length === 0 ? (
            <Text style={styles.muted}>{t('musicRequests.noResults')}</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {search.data.results.map((r) => (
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
          ))}

        <Text style={styles.title} accessibilityRole="header">{t(admin ? 'musicRequests.all' : 'musicRequests.yours')}</Text>
        {list.isLoading ? (
          <Loading />
        ) : !list.data ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <Text style={styles.muted}>{t('musicRequests.none')}</Text>
        ) : (
          list.data.items.map((r) => (
            <Card key={r.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Cover path={r.cover} size={52} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ color: colors.ink, fontWeight: '600' }} numberOfLines={1}>{r.title}</Text>
                  <Text style={[styles.muted, { fontSize: 13 }]} numberOfLines={1}>{albumLine([r.artist, r.year, r.user ? t('musicRequests.by', { name: r.user }) : null])}</Text>
                  <StateText state={r.state} />
                </View>
              </View>
              {r.download && <DownloadBar download={r.download} title={r.title} />}
              {r.declineReason ? <Text style={[styles.muted, { fontSize: 13 }]}>{t('musicRequests.reason', { reason: r.declineReason })}</Text> : null}
              {r.state === 'failed' && r.error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{r.error}</Text> : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {admin && (r.state === 'pending' || r.state === 'failed') && (
                  <SmallButton label={t('musicRequests.approve')} filled busy={act.isPending && act.variables?.r.id === r.id && act.variables.action === 'approve'} onPress={() => act.mutate({ r, action: 'approve' })} />
                )}
                {admin && r.state === 'pending' && <SmallButton label={t('musicRequests.decline')} danger onPress={() => { setReason(''); setDeclining(r); }} />}
                {(admin || r.state === 'pending') && (
                  <SmallButton label={t('musicRequests.cancel')} danger busy={act.isPending && act.variables?.r.id === r.id && act.variables.action === 'cancel'} onPress={() => act.mutate({ r, action: 'cancel' })} />
                )}
              </View>
            </Card>
          ))
        )}
      </ScrollView>
      <Modal visible={!!declining} transparent animationType="fade" onRequestClose={() => setDeclining(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
            <Text style={styles.title} accessibilityRole="header">{t('musicRequests.declineTitle', { title: declining?.title ?? '' })}</Text>
            <Field label={t('musicRequests.declineReason')} value={reason} onChangeText={setReason} maxLength={300} multiline />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
              <Button label={t('common.cancel')} variant="ghost" onPress={() => setDeclining(null)} />
              <Button
                label={t('musicRequests.decline')}
                busy={act.isPending && act.variables?.action === 'decline'}
                onPress={() => {
                  if (!declining) return;
                  act.mutate({ r: declining, action: 'decline', reason }, { onSettled: () => setDeclining(null) });
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
      <MusicMiniBar />
    </View>
  );
}
