import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Disc3, Download, RefreshCw, X } from 'lucide-react';
import { DOWNLOAD_POLL_MS } from '../../lib/download';
import { discoveryApi, roundLine, type MusicDiscovery } from '../../lib/musicRequests';
import { Button } from '../Button';
import { DownloadBar } from '../Discover';
import { ErrorState } from '../States';
import { toast } from '../Toast';
import { useT, type MessageKey } from '../../i18n';

const TONE = { suggested: 'text-muted', sent: 'text-muted', available: 'text-ok', failed: 'text-warn' } as const;

function Sleeve({ cover, title }: { cover: string | null; title: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="grid aspect-square w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-raised text-faint">
      {cover && !broken ? <img src={cover} alt="" loading="lazy" className="size-full object-cover" onError={() => setBroken(true)} /> : <Disc3 className="size-6" aria-label={title} />}
    </div>
  );
}

/**
 * Music → Requests, for administrators with ListenBrainz's new music on: artists like the ones listened
 * to here that are not on the server yet, with one album each to send to Lidarr (or what was sent by itself).
 */
export function MusicDiscoveries() {
  const { t } = useT();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['music', 'discoveries'],
    queryFn: discoveryApi.list,
    refetchInterval: (query) => (query.state.data?.items.some((i) => i.state === 'sent') ? DOWNLOAD_POLL_MS : false),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['music', 'discoveries'] });
  const send = useMutation({
    mutationFn: (d: MusicDiscovery) => discoveryApi.send(d.id),
    onSuccess: (d) => { if (d.state === 'failed') toast.error(d.error ?? t('musicConnections.discoveryStates.failed')); else toast.success(t('musicConnections.sentToLidarr')); refresh(); },
    onError: (e) => toast.error(e),
  });
  const skip = useMutation({
    mutationFn: (d: MusicDiscovery) => discoveryApi.dismiss(d.id),
    onSuccess: refresh,
    onError: (e) => toast.error(e),
  });
  const run = useMutation({
    mutationFn: discoveryApi.run,
    onSuccess: (r) => { toast.success(t('musicConnections.discoverFound', { count: r.found })); refresh(); },
    onError: (e) => toast.error(e),
  });

  if (list.isPending) return null;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const data = list.data;
  if (!data.active && !data.items.length) return null;
  const round = roundLine(data.lastRound);

  return (
    <section className="space-y-3 px-4 sm:px-8" aria-labelledby="music-discoveries">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="music-discoveries" className="font-display text-xl font-semibold">{t('musicConnections.discoverTitle')}</h2>
        {data.active && <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={run.isPending} onClick={() => run.mutate()}>{t('musicConnections.discoverRun')}</Button>}
      </div>
      <p className="text-xs text-faint">{data.discover === 'auto' ? t('musicConnections.discoverAuto', { perWeek: data.perWeek, sent: data.sentThisWeek }) : t('musicConnections.discoverSuggest')}</p>
      {round && <p className="text-xs text-muted" data-testid="discovery-round">{t(round.key as MessageKey, round.vars)}</p>}
      {data.items.length === 0 ? (
        <p className="text-sm text-muted">{t('musicConnections.discoverNone')}</p>
      ) : (
        <ul className="panel divide-y divide-line/60">
          {data.items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-4 p-3 sm:flex-nowrap">
              <Sleeve cover={d.cover} title={d.title ?? d.artist} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{d.title ?? d.artist}</p>
                <p className="truncate text-xs text-muted">{[d.artist, d.year].filter(Boolean).join(' · ')}</p>
                <p className="truncate text-xs text-faint">{t('musicConnections.because', { names: d.because })}</p>
                <span className={`text-xs ${TONE[d.state]}`}>{t(`musicConnections.discoveryStates.${d.state}`)}</span>
                {d.download && <DownloadBar download={d.download} title={d.title ?? d.artist} />}
                {d.state === 'failed' && d.error && <p className="mt-1 text-xs text-warn">{d.error}</p>}
              </div>
              {(d.state === 'suggested' || d.state === 'failed') && (
                <>
                  <Button size="sm" variant="secondary" icon={<Download className="size-4" />} loading={send.isPending && send.variables?.id === d.id} onClick={() => send.mutate(d)} aria-label={`${t('musicConnections.send')}: ${d.title ?? d.artist}`}>
                    <span className="hidden sm:inline">{t('musicConnections.send')}</span>
                  </Button>
                  <Button size="sm" variant="ghost" icon={<X className="size-4" />} loading={skip.isPending && skip.variables?.id === d.id} onClick={() => skip.mutate(d)} aria-label={`${t('musicConnections.skip')}: ${d.title ?? d.artist}`}>
                    <span className="hidden sm:inline">{t('musicConnections.skip')}</span>
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
