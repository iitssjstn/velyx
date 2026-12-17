import { useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AdminScreen, Card } from '../components/Admin';
import { Artwork } from '../components/media';
import { useNotices } from '../components/useNotices';
import { ErrorState, FocusPressable, Loading, styles } from '../components/ui';
import { noticeLines, noticeTarget, seasonListText } from '../lib/notices';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';

/** Messages about what you asked for: here now (opens it), or declined (with why). Opening marks them read. */
export default function Notices() {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const q = useNotices();
  const read = useMutation({
    mutationFn: () => api.post('/api/notices/read', {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [serverUrl, 'notices'] }),
  });
  const unread = q.data?.unread ?? 0;
  useEffect(() => {
    if (unread > 0 && !read.isPending) read.mutate();
    // Once per arrival of new ones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <AdminScreen title={t('notices.title')} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      {q.data.items.length === 0 && <Text style={styles.muted}>{t('notices.none')}</Text>}
      {q.data.items.map((n) => {
        const line = noticeLines(n);
        return (
          <FocusPressable key={n.id} accessibilityRole="link" onPress={() => router.push(noticeTarget(n) as Href)} style={Platform.isTV ? { borderRadius: radius.lg } : undefined}>
            <Card>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Artwork path={n.posterPath} size="w185" label={n.title} style={{ width: 44, height: 66, borderRadius: radius.sm }} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.body, { fontWeight: '600', color: n.read ? colors.ink : colors.accent }]}>{t(line.key, { title: n.title, seasons: seasonListText(line.seasons, t('notices.and')) })}</Text>
                  {line.why ? <Text style={styles.muted}>{t('notices.why', { reason: line.why })}</Text> : null}
                  <Text style={[styles.muted, { fontSize: 12 }]}>{new Date(n.createdAt).toLocaleDateString()}</Text>
                </View>
              </View>
            </Card>
          </FocusPressable>
        );
      })}
    </AdminScreen>
  );
}
