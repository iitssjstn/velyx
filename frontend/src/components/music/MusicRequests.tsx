import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Disc3, Download, Plus, Search, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { DOWNLOAD_POLL_MS } from '../../lib/download';
import { markAsked, musicRequestsApi, notOnServer, requestTone, resultMark, stillOpen, type MusicRequest, type MusicRequestResult, type MusicRequestState, type ResultMark } from '../../lib/musicRequests';
import { Button } from '../Button';
import { DownloadBar } from '../Discover';
import { ConfirmModal } from '../Modal';
import { ErrorState, Spinner } from '../States';
import { toast } from '../Toast';
import { useT } from '../../i18n';

const TONE = { ok: 'text-ok', wait: 'text-muted', bad: 'text-warn' } as const;

function Sleeve({ cover, title }: { cover: string | null; title: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="grid aspect-square w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-raised text-faint">
      {cover && !broken ? <img src={cover} alt="" loading="lazy" className="size-full object-cover" onError={() => setBroken(true)} /> : <Disc3 className="size-6" aria-label={title} />}
    </div>
  );
}

function StateLine({ state }: { state: MusicRequestState }) {
  const { t } = useT();
  return <span className={`text-xs ${TONE[requestTone(state)]}`}>{t(`musicConnections.states.${state}`)}</span>;
}

/** Where a search result stands, in the place of the request button. */
function ResultBadge({ mark }: { mark: NonNullable<ResultMark> }) {
  const { t } = useT();
  const done = mark.kind === 'here' || (mark.kind === 'request' && mark.state === 'available') || (mark.kind === 'lidarr' && mark.has === 'available');
  const fetching = (mark.kind === 'request' && mark.state === 'approved') || (mark.kind === 'lidarr' && mark.has === 'fetching');
  const Icon = done ? Check : fetching ? Download : Clock;
  const label = mark.kind === 'here' ? t('musicConnections.here') : mark.kind === 'request' ? t(`musicConnections.states.${mark.state}`) : t(`musicConnections.lidarr.${mark.has}`);
  return (
    <span className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs ${done ? 'border-ok/40 text-ok' : 'border-line text-muted'}`}>
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * Albums Lidarr finds for a search, each with a button to ask for it (or where it stands). Used by
 * Music → Requests and by the search at the top of Music, so searching and asking are one thing.
 * `skipHere` leaves out what is on the server already (the library results above show it).
 */
export function RequestResults({ q, skipHere = false }: { q: string; skipHere?: boolean }) {
  const { t } = useT();
  const qc = useQueryClient();
  const search = useQuery({ queryKey: ['music', 'requests', 'search', q], queryFn: () => musicRequestsApi.search(q), enabled: q.length >= 2 });
  const ask = useMutation({
    mutationFn: (r: MusicRequestResult) => musicRequestsApi.ask(r.mbid),
    onSuccess: (made, r) => {
      // The button turns into the request's state at once, before the search comes back.
      qc.setQueryData<{ results: MusicRequestResult[] }>(['music', 'requests', 'search', q], (old) => (old ? { results: markAsked(old.results, r.mbid, made.state) } : old));
      if (made.state === 'failed') toast.error(made.error ?? t('musicConnections.states.failed'));
      else if (made.state === 'waiting') toast.success(t('musicConnections.waitingHint'));
      else toast.success(made.state === 'approved' ? t('musicConnections.sentInstant') : t('musicConnections.sent'));
    },
    onError: (e) => toast.error(e),
    // Also after an error: a request that went through slowly, or one made elsewhere, shows its state.
    onSettled: () => void qc.invalidateQueries({ queryKey: ['music', 'requests'] }),
  });

  if (q.length < 2) return null;
  if (search.isPending) return <div className="grid place-items-center py-8"><Spinner /></div>;
  if (search.isError) return <ErrorState error={search.error} onRetry={() => void search.refetch()} />;
  const results = skipHere ? notOnServer(search.data.results) : search.data.results;
  if (results.length === 0) return <p className="text-sm text-muted">{t('musicConnections.noResults')}</p>;
  return (
    <ul className="panel divide-y divide-line/60" aria-label={t('musicConnections.resultsLabel')}>
      {results.map((r) => (
        <li key={r.mbid} className="flex items-center gap-4 p-3">
          <Sleeve cover={r.cover} title={r.title} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.title}</p>
            <p className="truncate text-xs text-muted">{[r.artist, r.year, r.type].filter(Boolean).join(' · ')}</p>
          </div>
          {(() => {
            const mark = resultMark(r);
            return mark ? (
              <ResultBadge mark={mark} />
            ) : (
              <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} loading={ask.isPending && ask.variables?.mbid === r.mbid} onClick={() => ask.mutate(r)} aria-label={`${t('musicConnections.ask')}: ${r.title}`}>
                {t('musicConnections.ask')}
              </Button>
            );
          })()}
        </li>
      ))}
    </ul>
  );
}

/** Music → Requests: find an album through Lidarr and ask for it; the requests made, with how far Lidarr is. */
export function MusicRequests({ instant }: { instant: boolean }) {
  const { t } = useT();
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const list = useQuery({
    queryKey: ['music', 'requests', 'list'],
    queryFn: musicRequestsApi.list,
    refetchInterval: (query) => (stillOpen(query.state.data?.items ?? []) ? DOWNLOAD_POLL_MS : false),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['music', 'requests'] });

  const cancel = useMutation({
    mutationFn: (r: MusicRequest) => musicRequestsApi.cancel(r.id),
    onSuccess: () => { toast.success(t('musicConnections.cancelled')); refresh(); },
    onError: (e) => toast.error(e),
  });
  const approve = useMutation({
    mutationFn: (r: MusicRequest) => musicRequestsApi.approve(r.id),
    onSuccess: (r) => { if (r.state === 'failed') toast.error(r.error ?? t('musicConnections.states.failed')); else toast.success(r.state === 'waiting' ? t('musicConnections.waitingHint') : t('musicConnections.approved')); refresh(); },
    onError: (e) => toast.error(e),
  });
  const [declining, setDeclining] = useState<MusicRequest | null>(null);
  const [reason, setReason] = useState('');
  const decline = useMutation({
    mutationFn: ({ r, why }: { r: MusicRequest; why: string }) => musicRequestsApi.decline(r.id, why),
    onSuccess: () => { toast.success(t('musicConnections.declined')); setDeclining(null); refresh(); },
    onError: (e) => toast.error(e),
  });

  return (
    <div className="space-y-8 px-4 sm:px-8">
      <section className="space-y-3">
        <label className="relative block max-w-xl">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={t('musicConnections.searchPlaceholder')} aria-label={t('musicConnections.searchPlaceholder')} className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm placeholder:text-faint focus:border-accent focus:outline-none" />
        </label>
        <p className="text-xs text-faint">{instant ? t('musicConnections.instantHint') : t('musicConnections.approvalHint')}</p>
        <RequestResults q={q} />
        {typed.trim().length === 1 && <p className="text-xs text-faint">{t('musicConnections.searchHint')}</p>}
      </section>

      <section className="space-y-3" aria-labelledby="music-requests-list">
        <h2 id="music-requests-list" className="font-display text-xl font-semibold">{admin ? t('musicConnections.all') : t('musicConnections.yours')}</h2>
        {list.isPending ? <div className="grid place-items-center py-8"><Spinner /></div>
        : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        : list.data.items.length === 0 ? <p className="text-sm text-muted">{t('musicConnections.none')}</p>
        : (
          <ul className="panel divide-y divide-line/60">
            {list.data.items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-4 p-3 sm:flex-nowrap">
                <Sleeve cover={r.cover} title={r.title} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.title}</p>
                  <p className="truncate text-xs text-muted">{[r.artist, r.year, r.user ? t('musicConnections.by', { name: r.user }) : null].filter(Boolean).join(' · ')}</p>
                  <StateLine state={r.state} />
                  {r.download && <DownloadBar download={r.download} title={r.title} />}
                  {r.declineReason && <p className="mt-1 text-xs text-muted">{t('musicConnections.reason', { reason: r.declineReason })}</p>}
                  {r.state === 'failed' && r.error && <p className="mt-1 text-xs text-warn">{r.error}</p>}
                </div>
                {admin && (r.state === 'pending' || r.state === 'failed') && (
                  <>
                    <Button size="sm" variant="secondary" icon={<Check className="size-4" />} loading={approve.isPending && approve.variables?.id === r.id} onClick={() => approve.mutate(r)} aria-label={`${t('musicConnections.approve')}: ${r.title}`}>
                      <span className="hidden sm:inline">{t('musicConnections.approve')}</span>
                    </Button>
                    {r.state === 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => { setReason(''); setDeclining(r); }} aria-label={`${t('musicConnections.decline')}: ${r.title}`}>
                        {t('musicConnections.decline')}
                      </Button>
                    )}
                  </>
                )}
                {(admin || r.state === 'pending') && (
                  <Button size="sm" variant="ghost" icon={<X className="size-4" />} loading={cancel.isPending && cancel.variables?.id === r.id} onClick={() => cancel.mutate(r)} aria-label={`${t('musicConnections.cancel')}: ${r.title}`}>
                    <span className="hidden sm:inline">{t('musicConnections.cancel')}</span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmModal
        open={declining !== null}
        title={t('musicConnections.declineTitle', { title: declining?.title ?? '' })}
        confirmLabel={t('musicConnections.decline')}
        danger
        loading={decline.isPending}
        onConfirm={() => declining && decline.mutate({ r: declining, why: reason })}
        onClose={() => setDeclining(null)}
      >
        <label className="label" htmlFor="music-decline-reason">{t('musicConnections.declineReason')}</label>
        <textarea id="music-decline-reason" className="input min-h-20" maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      </ConfirmModal>
    </div>
  );
}
