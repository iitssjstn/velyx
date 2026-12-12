import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Captions, ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

interface BazarrConfig { url: string; hasKey: boolean }
interface SavedBazarr extends BazarrConfig { version: string | null }

/** Admin → Integrations → Bazarr: viewers can then ask it for a better subtitle from the player. */
export function BazarrSettings() {
  const { t } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'bazarr'], queryFn: () => api.get<BazarrConfig>('/api/admin/bazarr') });
  const config = q.data;
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => setUrl(config?.url ?? ''), [config?.url]);

  const save = useMutation({
    mutationFn: (body: { url: string; apiKey?: string }) => api.put<SavedBazarr>('/api/admin/bazarr', body),
    onSuccess: (result) => {
      qc.setQueryData<BazarrConfig>(['admin', 'bazarr'], { url: result.url, hasKey: result.hasKey });
      setUrl(result.url);
      setApiKey('');
      setVersion(result.hasKey ? result.version : undefined);
      toast.success(result.hasKey ? t('bazarr.saved') : t('bazarr.turnedOff'));
    },
    onError: (error) => toast.error(error),
  });
  const test = useMutation({
    mutationFn: () => api.post<{ version: string | null }>('/api/admin/bazarr/test'),
    onSuccess: (result) => { setVersion(result.version); toast.success(t('bazarr.connected')); },
    onError: (error) => { setVersion(undefined); toast.error(error); },
  });

  if (q.isLoading) return <PageLoader />;
  if (q.error || !config) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const on = config.hasKey && Boolean(config.url);

  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="bazarr-title">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bazarr-title" className="flex items-center gap-2 font-display text-lg font-semibold">
            <Captions className="size-5 text-accent" aria-hidden="true" />{t('bazarr.title')}
          </h2>
          <p className="mt-1 text-sm text-muted">{t('bazarr.description')}</p>
        </div>
        {on && (
          <a href={config.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-muted hover:bg-raised hover:text-ink">
            {t('bazarr.open')}<ExternalLink className="size-4" aria-hidden="true" />
          </a>
        )}
      </header>
      <form onSubmit={(event) => { event.preventDefault(); save.mutate({ url: url.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }); }} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="bazarr-url">{t('bazarr.url')}</label>
          <input id="bazarr-url" type="url" className="input" autoComplete="url" maxLength={300} placeholder={t('bazarr.urlPlaceholder')} value={url} onChange={(event) => setUrl(event.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="bazarr-key">{t('bazarr.apiKey')}</label>
          <input id="bazarr-key" type="password" className="input font-mono text-sm" autoComplete="new-password" maxLength={200} placeholder={config.hasKey ? t('bazarr.keyKept') : ''} value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={save.isPending} disabled={!url.trim() || (!config.hasKey && !apiKey.trim())}>{t('bazarr.save')}</Button>
          {on && <Button type="button" size="sm" variant="secondary" loading={test.isPending} icon={<RefreshCw className="size-4" />} onClick={() => test.mutate()}>{t('bazarr.test')}</Button>}
          {on && <Button type="button" size="sm" variant="ghost" loading={save.isPending} onClick={() => { setUrl(''); setApiKey(''); save.mutate({ url: '' }); }}>{t('bazarr.turnOff')}</Button>}
        </div>
      </form>
      <p className="text-xs text-faint">{t('bazarr.keyHint')}</p>
      {on && version !== undefined && (
        <p className="text-sm text-ok" role="status">{version ? t('bazarr.connectedVersion', { version }) : t('bazarr.connected')}</p>
      )}
    </section>
  );
}
