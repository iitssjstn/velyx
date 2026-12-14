import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Library, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

export interface MusicBrainzStatus { enabled: boolean; albums: number; matched: number; waiting: number; covers: number; running: boolean; lastError: string | null }
export interface MusicBrainzConfig { enabled: boolean; contact: string; url: string; covers: boolean; status: MusicBrainzStatus }

/**
 * Admin → Integrations → MusicBrainz: years, genres and missing covers of albums. Set up by the
 * administrator with their own contact address; this server asks MusicBrainz itself.
 */
export function MusicBrainzSettings() {
  const { t } = useT();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'musicbrainz'],
    queryFn: () => api.get<MusicBrainzConfig>('/api/admin/musicbrainz'),
    refetchInterval: (query) => (query.state.data?.status.running ? 5000 : false),
  });
  const config = q.data;
  const [enabled, setEnabled] = useState(false);
  const [contact, setContact] = useState('');
  const [url, setUrl] = useState('');
  const [covers, setCovers] = useState(true);
  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setContact(config.contact);
    setUrl(config.url);
    setCovers(config.covers);
  }, [config?.enabled, config?.contact, config?.url, config?.covers]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => api.put<MusicBrainzConfig>('/api/admin/musicbrainz', { enabled, contact: contact.trim(), url: url.trim(), covers }),
    onSuccess: (result) => { qc.setQueryData(['admin', 'musicbrainz'], result); toast.success(t('musicConnections.mbSaved')); },
    onError: (error) => toast.error(error),
  });
  const run = useMutation({
    mutationFn: () => api.post<{ status: MusicBrainzStatus }>('/api/admin/musicbrainz/run'),
    onSuccess: (result) => qc.setQueryData<MusicBrainzConfig>(['admin', 'musicbrainz'], (old) => (old ? { ...old, status: result.status } : old)),
    onError: (error) => toast.error(error),
  });

  if (q.isLoading) return <PageLoader />;
  if (q.error || !config) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = config.status;

  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="musicbrainz-title">
      <header>
        <h2 id="musicbrainz-title" className="flex items-center gap-2 font-display text-lg font-semibold">
          <Library className="size-5 text-accent" aria-hidden="true" />{t('musicConnections.mbTitle')}
        </h2>
        <p className="mt-1 text-sm text-muted">{t('musicConnections.mbDescription')}</p>
      </header>
      <form onSubmit={(event) => { event.preventDefault(); save.mutate(); }} className="space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>{t('musicConnections.mbOn')}</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mb-contact">{t('musicConnections.mbContact')}</label>
            <input id="mb-contact" className="input" maxLength={200} value={contact} onChange={(event) => setContact(event.target.value)} />
            <p className="mt-1 text-xs text-faint">{t('musicConnections.mbContactHint')}</p>
          </div>
          <div>
            <label className="label" htmlFor="mb-url">{t('musicConnections.mbUrl')}</label>
            <input id="mb-url" type="url" className="input" maxLength={300} value={url} onChange={(event) => setUrl(event.target.value)} />
            <p className="mt-1 text-xs text-faint">{t('musicConnections.mbUrlHint')}</p>
          </div>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={covers} onChange={(event) => setCovers(event.target.checked)} />
          <span>{t('musicConnections.mbCovers')}</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={save.isPending} disabled={enabled && !contact.trim()}>{t('musicConnections.save')}</Button>
          {config.enabled && <Button type="button" size="sm" variant="secondary" loading={run.isPending} disabled={s.running} icon={<RefreshCw className="size-4" />} onClick={() => run.mutate()}>{t('musicConnections.mbRun')}</Button>}
        </div>
      </form>
      {config.enabled && (
        <div className="space-y-1 text-sm" role="status">
          <p className="text-muted">{s.running ? t('musicConnections.mbRunning') : t('musicConnections.mbStatus', { matched: s.matched, albums: s.albums, covers: s.covers, waiting: s.waiting })}</p>
          {s.lastError && <p className="text-warn">{t('musicConnections.mbError', { error: s.lastError })}</p>}
        </div>
      )}
    </section>
  );
}
