import { useMemo, useState } from 'react';
import { Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Card, SmallButton, useAdminAction } from '../../components/Admin';
import { DownloadBar } from '../../components/DownloadBar';
import { Cover, MusicMiniBar } from '../../components/Music';
import { Button, ErrorState, Field, Loading, styles } from '../../components/ui';
import { useDebounced } from '../../components/useDebounced';
import { dialog } from '../../lib/dialog';
import { DOWNLOAD_POLL_MS } from '../../lib/download';
import { albumLine, canAsk, musicRequestsApi, requestTone, stateKey, stillOpen, type MusicRequest, type MusicRequestResult, type MusicRequestState } from '../../lib/musicRequests';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';

const TONE = { ok: colors.ok, muted: colors.muted, warn: colors.danger } as const;

function StateText({ state }: { state: MusicRequestState }) {
  const { t } = useSession();
  return <Text style={{ color: TONE[requestTone(state)], fontSize: 13 }}>{t(stateKey(state))}</Text>;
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
  const ask = useAdminAction((r: MusicRequestResult) => requests.ask(r.mbid).then((made) => dialog.alert('Vidalune', t(made.state === 'approved' ? 'musicRequests.sentInstant' : 'musicRequests.sent'))), keys);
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
                  {r.here ? (
                    <StateText state="available" />
                  ) : canAsk(r) ? (
                    <SmallButton label={t('musicRequests.ask')} filled busy={ask.isPending && ask.variables?.mbid === r.mbid} onPress={() => ask.mutate(r)} />
                  ) : (
                    <StateText state={r.requested!} />
                  )}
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
