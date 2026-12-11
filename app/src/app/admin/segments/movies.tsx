import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AdminScreen, Card, Pill, SmallButton, confirmThen, useAdminAction } from '../../../components/Admin';
import { ErrorState, Loading, styles } from '../../../components/ui';
import { SegmentEditor } from '../../../components/SegmentEditor';
import { dialog } from '../../../lib/dialog';
import { formatClock } from '../../../lib/format';
import { moviesMatching, type MovieCredits } from '../../../lib/adminPages';
import { colors } from '../../../lib/theme';
import { useSession } from '../../../lib/session';

/** Admin → Intros and credits → Movies: the credits of each movie, found or set by hand. */
export default function SegmentMovies() {
  const { api, t, serverUrl } = useSession();
  const key = [serverUrl, 'admin', 'segments'];
  const q = useQuery({ queryKey: [...key, 'movies'], queryFn: () => api.get<{ movies: MovieCredits[] }>('/api/admin/segments/movies') });
  const reset = useAdminAction(
    async (id: number) => {
      await api.del(`/api/admin/segments/movies/${id}`);
      dialog.alert('Vidalune', t('segments.movieRemoved'));
    },
    [key],
  );
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { shown, more } = moviesMatching(q.data.movies, query);
  const line = (label: string, p: { start: number; end: number; source?: string | null } | null) =>
    `${label}: ${p ? `${formatClock(p.start)}–${formatClock(p.end)}${p.source && p.source !== 'manual' ? ` · ${t(`segments.source.${p.source as 'video'}`)}` : ''}` : t('segments.none')}`;
  return (
    <AdminScreen title={t('segments.moviesTitle')} refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Text style={styles.muted}>{t('segments.moviesText')}</Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t('segments.moviesSearch')}
        placeholderTextColor={colors.faint}
        accessibilityLabel={t('segments.moviesSearch')}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      <Card>
        {shown.length === 0 && <Text style={styles.muted}>{t('segments.moviesNone')}</Text>}
        {shown.map((m) => {
          const seg = m.segments;
          return (
            <View key={m.id} style={{ gap: 3, paddingVertical: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={[styles.body, { fontWeight: '600' }]} onPress={() => router.push(`/movie/${m.id}`)}>
                  {m.title}
                  {m.year ? ` (${m.year})` : ''}
                </Text>
                {seg?.manual ? <Pill text={t('segments.manualOne')} /> : null}
              </View>
              {!seg ? (
                <Text style={styles.muted}>{t('segments.notYet')}</Text>
              ) : seg.status === 'error' ? (
                <Text style={styles.error}>{seg.error ?? t('segments.failed')}</Text>
              ) : (
                <>
                  <Text style={styles.muted}>{line(t('report.kind.credits'), seg.credits)}</Text>
                  {seg.postCredits ? <Text style={styles.muted}>{line(t('segmentEdit.postCredits'), seg.postCredits)}</Text> : null}
                </>
              )}
              {editing === m.id ? (
                <SegmentEditor movie={m} onClose={() => setEditing(null)} />
              ) : (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <SmallButton label={t('segmentEdit.edit')} onPress={() => setEditing(m.id)} />
                  {seg?.manual && (
                    <SmallButton
                      label={t('segments.removeCorrection')}
                      danger
                      busy={reset.isPending && reset.variables === m.id}
                      onPress={() => confirmThen(t('segments.removeMovieCorrectionText'), t('segments.removeCorrection'), t('common.cancel'), () => reset.mutate(m.id))}
                    />
                  )}
                </View>
              )}
            </View>
          );
        })}
        {more > 0 && <Text style={styles.muted}>{t('segments.moviesMore', { n: more })}</Text>}
      </Card>
    </AdminScreen>
  );
}
