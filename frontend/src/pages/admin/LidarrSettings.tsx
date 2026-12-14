import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Disc3, ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

export interface LidarrConfig {
  url: string;
  hasKey: boolean;
  qualityProfileId: number | null;
  metadataProfileId: number | null;
  rootFolder: string;
  ready: boolean;
}
interface SavedLidarr extends LidarrConfig { version: string | null }
interface LidarrOptions {
  qualityProfiles: Array<{ id: number; name: string }>;
  metadataProfiles: Array<{ id: number; name: string }>;
  rootFolders: Array<{ path: string; freeSpace: number | null }>;
}
interface LidarrBody { url: string; apiKey?: string; qualityProfileId?: number | null; metadataProfileId?: number | null; rootFolder?: string }

/** Admin → Integrations → Lidarr: people can then ask for albums under Music → Requests. */
export function LidarrSettings() {
  const { t } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'lidarr'], queryFn: () => api.get<LidarrConfig>('/api/admin/lidarr') });
  const config = q.data;
  const on = Boolean(config?.hasKey && config.url);
  const options = useQuery({ queryKey: ['admin', 'lidarr', 'options', config?.url], queryFn: () => api.get<LidarrOptions>('/api/admin/lidarr/options'), enabled: on });
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [quality, setQuality] = useState('');
  const [metadata, setMetadata] = useState('');
  const [folder, setFolder] = useState('');
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => setUrl(config?.url ?? ''), [config?.url]);
  useEffect(() => {
    setQuality(config?.qualityProfileId ? String(config.qualityProfileId) : '');
    setMetadata(config?.metadataProfileId ? String(config.metadataProfileId) : '');
    setFolder(config?.rootFolder ?? '');
  }, [config?.qualityProfileId, config?.metadataProfileId, config?.rootFolder]);

  const save = useMutation({
    mutationFn: (body: LidarrBody) => api.put<SavedLidarr>('/api/admin/lidarr', body),
    onSuccess: (result, body) => {
      const { version: v, ...saved } = result;
      qc.setQueryData<LidarrConfig>(['admin', 'lidarr'], saved);
      void qc.invalidateQueries({ queryKey: ['music', 'requests'] });
      setApiKey('');
      setVersion(result.hasKey ? v : undefined);
      toast.success(!result.hasKey ? t('musicConnections.lidarrOff') : 'qualityProfileId' in body ? t('musicConnections.choicesSaved') : t('musicConnections.lidarrSaved'));
    },
    onError: (error) => toast.error(error),
  });
  const test = useMutation({
    mutationFn: () => api.post<{ version: string | null }>('/api/admin/lidarr/test'),
    onSuccess: (result) => { setVersion(result.version); toast.success(t('musicConnections.connected')); },
    onError: (error) => { setVersion(undefined); toast.error(error); },
  });

  if (q.isLoading) return <PageLoader />;
  if (q.error || !config) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const choices = options.data;

  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="lidarr-title">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="lidarr-title" className="flex items-center gap-2 font-display text-lg font-semibold">
            <Disc3 className="size-5 text-accent" aria-hidden="true" />{t('musicConnections.lidarrTitle')}
          </h2>
          <p className="mt-1 text-sm text-muted">{t('musicConnections.lidarrDescription')}</p>
        </div>
        {on && (
          <a href={config.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-muted hover:bg-raised hover:text-ink">
            {t('musicConnections.openLidarr')}<ExternalLink className="size-4" aria-hidden="true" />
          </a>
        )}
      </header>
      <form onSubmit={(event) => { event.preventDefault(); save.mutate({ url: url.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }); }} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="lidarr-url">{t('musicConnections.lidarrUrl')}</label>
          <input id="lidarr-url" type="url" className="input" autoComplete="url" maxLength={300} placeholder={t('musicConnections.lidarrUrlPlaceholder')} value={url} onChange={(event) => setUrl(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="lidarr-key">{t('musicConnections.lidarrKey')}</label>
          <input id="lidarr-key" type="password" className="input font-mono text-sm" autoComplete="new-password" maxLength={200} placeholder={config.hasKey ? t('musicConnections.keyKept') : ''} value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={save.isPending} disabled={!url.trim() || (!config.hasKey && !apiKey.trim())}>{t('musicConnections.save')}</Button>
          {on && <Button type="button" size="sm" variant="secondary" loading={test.isPending} icon={<RefreshCw className="size-4" />} onClick={() => test.mutate()}>{t('musicConnections.test')}</Button>}
          {on && <Button type="button" size="sm" variant="ghost" loading={save.isPending} onClick={() => { setUrl(''); setApiKey(''); save.mutate({ url: '' }); }}>{t('musicConnections.disconnect')}</Button>}
        </div>
      </form>
      <p className="text-xs text-faint">{t('musicConnections.lidarrKeyHint')}</p>
      {on && version !== undefined && (
        <p className="text-sm text-ok" role="status">{version ? t('musicConnections.connectedVersion', { version }) : t('musicConnections.connected')}</p>
      )}
      {on && options.isError && <ErrorState error={options.error} onRetry={() => void options.refetch()} />}
      {on && choices && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ url: config.url, qualityProfileId: quality ? Number(quality) : null, metadataProfileId: metadata ? Number(metadata) : null, rootFolder: folder });
          }}
          className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
        >
          <div>
            <label className="label" htmlFor="lidarr-quality">{t('musicConnections.qualityProfile')}</label>
            <select id="lidarr-quality" className="input" value={quality} onChange={(event) => setQuality(event.target.value)}>
              <option value="">{t('musicConnections.choose')}</option>
              {choices.qualityProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="lidarr-metadata">{t('musicConnections.metadataProfile')}</label>
            <select id="lidarr-metadata" className="input" value={metadata} onChange={(event) => setMetadata(event.target.value)}>
              <option value="">{t('musicConnections.choose')}</option>
              {choices.metadataProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="lidarr-folder">{t('musicConnections.rootFolder')}</label>
            <select id="lidarr-folder" className="input" value={folder} onChange={(event) => setFolder(event.target.value)}>
              <option value="">{t('musicConnections.choose')}</option>
              {choices.rootFolders.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
            </select>
          </div>
          <Button type="submit" size="sm" loading={save.isPending}>{t('musicConnections.saveChoices')}</Button>
        </form>
      )}
      {on && <p className={`text-sm ${config.ready ? 'text-ok' : 'text-warn'}`} role="status">{config.ready ? t('musicConnections.ready') : t('musicConnections.notReady')}</p>}
    </section>
  );
}
