import { useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AdminScreen, Card, Chips, confirmThen, Pill, SmallButton, useAdminAction } from '../../components/Admin';
import { DownloadBar } from '../../components/DownloadBar';
import { Artwork } from '../../components/media';
import { Button, ErrorState, Field, Loading, styles } from '../../components/ui';
import { requestActions, type AdminRequest, type RequestAction, type RequestChoice } from '../../lib/admin';
import { DOWNLOAD_POLL_MS } from '../../lib/download';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';

/** Admin → Requests: everyone's requests; approve or decline one waiting for it, or cancel one. */
export default function Requests() {
  const { api, t, serverUrl } = useSession();
  const q = useQuery({
    queryKey: [serverUrl, 'admin', 'requests'],
    queryFn: () => api.get<AdminRequest[]>('/api/admin/seerr/requests'),
    refetchInterval: (query) => (query.state.data?.some((r) => r.download) ? DOWNLOAD_POLL_MS : false),
  });
  const act = useAdminAction(
    ({ r, action, reason, choice }: { r: AdminRequest; action: Exclude<RequestAction, 'approveWith'>; reason?: string; choice?: RequestChoice }) =>
      action === 'cancel'
        ? api.del(`/api/admin/seerr/requests/${r.id}`)
        : api.post(`/api/admin/seerr/requests/${r.id}/${action}`, action === 'decline' && reason?.trim() ? { reason: reason.trim() } : action === 'approve' && choice ? choice : {}),
    [[serverUrl, 'admin'], [serverUrl, 'seerr']],
  );
  // Declining asks first, with room to say why (whoever asked sees it).
  const [declining, setDeclining] = useState<AdminRequest | null>(null);
  const [reason, setReason] = useState('');
  // Approving with another quality profile or folder of Radarr/Sonarr, for this request only.
  const [choosing, setChoosing] = useState<AdminRequest | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const run = (r: AdminRequest, action: RequestAction) => {
    if (action === 'approve') return act.mutate({ r, action });
    if (action === 'approveWith') return setChoosing(r);
    if (action === 'decline') {
      setReason('');
      setDeclining(r);
      return;
    }
    confirmThen(t('admin.cancelConfirm', { title: r.title }), t('admin.cancelRequest'), t('common.cancel'), () => act.mutate({ r, action }));
  };
  const label = { approve: t('admin.approve'), approveWith: t('admin.approveWith'), decline: t('admin.decline'), cancel: t('admin.cancelRequest') };
  return (
    <AdminScreen title={t('admin.requests')} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {q.data.length === 0 && <Text style={styles.muted}>{t('admin.noRequests')}</Text>}
      {q.data.map((r) => (
        <Card key={r.id}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Artwork path={r.posterPath} size="w185" label={r.title} style={{ width: 56, height: 84, borderRadius: radius.sm }} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={[styles.body, { fontWeight: '600' }]} numberOfLines={2}>{r.title}</Text>
              <Text style={styles.muted}>
                {r.mediaType === 'movie' ? t('admin.movie') : t('admin.show')} · {r.user ?? '—'} · {new Date(r.createdAt).toLocaleDateString()}
              </Text>
              <Pill text={t(`admin.state.${r.state}`)} tone={r.state === 'requested' ? 'warn' : r.state === 'declined' || r.state === 'failed' ? 'danger' : r.state === 'available' ? 'ok' : 'muted'} />
              {r.download ? <DownloadBar download={r.download} title={r.title} /> : null}
              {r.state === 'failed' && r.error ? <Text style={[styles.muted, { color: colors.danger }]}>{r.error}</Text> : null}
            </View>
          </View>
          {requestActions(r.state, r.via).length > 0 && (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {requestActions(r.state, r.via).map((a) => (
                <SmallButton key={a} label={label[a]} filled={a === 'approve'} danger={a === 'decline' || a === 'cancel'} busy={act.isPending && act.variables?.r.id === r.id && act.variables.action === a} disabled={act.isPending && act.variables?.r.id === r.id} onPress={() => run(r, a)} />
              ))}
            </View>
          )}
        </Card>
      ))}
      <Modal visible={!!declining} transparent animationType="fade" onRequestClose={() => setDeclining(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
            <Text style={styles.title} accessibilityRole="header">{t('admin.declineConfirm', { title: declining?.title ?? '' })}</Text>
            <Field label={t('admin.declineReason')} value={reason} onChangeText={setReason} maxLength={300} placeholder={t('admin.declineReasonHint')} multiline />
            <Text style={[styles.muted, { fontSize: 13 }]}>{t('admin.declineTold')}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
              <Button label={t('common.cancel')} variant="ghost" onPress={() => setDeclining(null)} />
              <Button
                label={t('admin.decline')}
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
      <ApproveWith
        request={choosing}
        busy={act.isPending && act.variables?.action === 'approve'}
        onApprove={(choice) => choosing && act.mutate({ r: choosing, action: 'approve', choice }, { onSettled: () => setChoosing(null) })}
        onClose={() => setChoosing(null)}
      />
    </AdminScreen>
  );
}

interface ArrOptions {
  profiles: { id: number; name: string }[];
  folders: { path: string }[];
}

/** Choose the quality profile and folder for one request that Vidalune sends to Radarr (movie) or Sonarr (show). */
function ApproveWith({ request, busy, onApprove, onClose }: { request: AdminRequest | null; busy: boolean; onApprove: (choice: RequestChoice) => void; onClose: () => void }) {
  const { api, t, serverUrl } = useSession();
  const service = request?.mediaType === 'tv' ? 'sonarr' : 'radarr';
  const saved = useQuery({
    queryKey: [serverUrl, 'admin', 'request-settings'],
    queryFn: () => api.get<Record<'radarr' | 'sonarr', { qualityProfileId: number | null; rootFolder: string }>>('/api/admin/requests'),
    enabled: !!request,
  });
  const options = useQuery({
    queryKey: [serverUrl, 'admin', 'request-options', service],
    queryFn: () => api.get<ArrOptions>(`/api/admin/requests/${service}/options`),
    enabled: !!request,
  });
  const [profile, setProfile] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  // Start from the usual ones until something is chosen.
  const usual = saved.data?.[service];
  const p = profile ?? (usual?.qualityProfileId ? String(usual.qualityProfileId) : '');
  const f = folder ?? usual?.rootFolder ?? '';
  const close = () => {
    setProfile(null);
    setFolder(null);
    onClose();
  };
  return (
    <Modal visible={!!request} transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
        <View accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <Text style={styles.title} accessibilityRole="header">{t('admin.approveWithTitle', { title: request?.title ?? '' })}</Text>
          {options.error ? (
            <ErrorState error={options.error} onRetry={() => void options.refetch()} />
          ) : !options.data ? (
            <Loading />
          ) : (
            <>
              <Text style={styles.label}>{t('admin.profile')}</Text>
              <Chips value={p} choices={options.data.profiles.map((x) => ({ value: String(x.id), label: x.name }))} onChange={setProfile} />
              <Text style={styles.label}>{t('admin.folder')}</Text>
              <Chips value={f} choices={options.data.folders.map((x) => ({ value: x.path, label: x.path }))} onChange={setFolder} />
              <Text style={[styles.muted, { fontSize: 13 }]}>{t('admin.approveWithHint')}</Text>
            </>
          )}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10 }}>
            <Button label={t('common.cancel')} variant="ghost" onPress={close} />
            <Button
              label={t('admin.approve')}
              busy={busy}
              disabled={!p || !f}
              onPress={() => {
                onApprove({ qualityProfileId: Number(p), rootFolder: f });
                setProfile(null);
                setFolder(null);
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
