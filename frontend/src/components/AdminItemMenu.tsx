import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Layers, MoreHorizontal, RefreshCw, Trash2, Wand2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { CollectionRef, SeasonDetail } from '../lib/types';
import { api } from '../lib/api';
import { toast } from './Toast';
import { FixMatchModal } from './FixMatchModal';
import { CollectionPicker } from './CollectionPicker';
import { ConfirmModal } from './Modal';
import { deleteBody, failureText, leavesPage, type DeleteChoice, type DeleteResult, type EpisodeChoice } from '../lib/deleteTitle';
import { episodeCode } from '../lib/format';
import { seasonName } from '../lib/series';
import { useT } from '../i18n';
import { useKeepOnScreen } from '../lib/hooks';

/** Where Sonarr or Radarr has this title; null when it is not connected or does not have it. */
interface ArrLink { service: 'sonarr' | 'radarr'; url: string | null }

/** Admin-only actions for a movie or show: collections, fix match, refresh metadata, its page in Sonarr or Radarr, and delete. */
export function AdminItemMenu({
  type,
  id,
  query,
  year,
  collections,
  title,
  seasons = [],
  onMatched,
}: {
  type: 'movie' | 'show';
  id: number;
  query: string;
  year: number | null;
  collections: CollectionRef[];
  /** The title, for the delete question. */
  title: string;
  /** A show's seasons: one of them can be deleted instead of the whole show. */
  seasons?: { seasonNumber: number; name: string }[];
  onMatched?: (id: number) => void;
}) {
  const qc = useQueryClient();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [fix, setFix] = useState(false);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [choice, setChoice] = useState<DeleteChoice>('all');
  const [episode, setEpisode] = useState<EpisodeChoice>('season');
  // The episodes of the chosen season, so one of them can be deleted on its own.
  const season = useQuery({
    queryKey: ['season', id, choice],
    queryFn: () => api.get<SeasonDetail>(`/api/shows/${id}/seasons/${choice}`),
    enabled: deleting && type === 'show' && choice !== 'all',
  });
  const episodes = (season.data?.episodes ?? []).filter((e) => e.fileId !== null);
  const picked = episode === 'season' ? null : episodes.find((e) => e.id === episode);
  // Its page in Sonarr (a show) or Radarr (a movie), asked when the menu opens; no row without one.
  const arrLink = useQuery({
    queryKey: ['admin', 'arr', 'link', type, id],
    queryFn: () => api.get<ArrLink>(`/api/admin/arr/link/${type}/${id}`),
    enabled: open,
    staleTime: 60_000,
  });
  const arrPage = arrLink.data?.url ?? null;
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useKeepOnScreen<HTMLDivElement>(open);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const refresh = useMutation({
    mutationFn: () => api.post<{ result: string }>(`/api/admin/refresh/${type}/${id}`),
    onSuccess: (r) => {
      toast.success(r.result === 'matched' ? t('adminItem.refreshed') : t('adminItem.noMatch'));
      void qc.invalidateQueries();
    },
    onError: (err) => toast.error(err),
  });
  const remove = useMutation({
    mutationFn: () => api.post<DeleteResult>('/api/admin/titles/delete', deleteBody(type, id, choice, episode)),
    onSuccess: (r) => {
      setDeleting(false);
      if (r.failed.length) toast.error(t('adminItem.deletedSome', { count: r.deleted, failed: r.failed.length, error: failureText(r.failed[0]) }));
      else
        toast.success(
          t('adminItem.deleted', {
            title:
              choice === 'all'
                ? title
                : picked
                  ? `${title} · ${episodeCode(picked.seasonNumber, picked.episodeNumber)}`
                  : `${title} · ${seasonName(seasons.find((x) => x.seasonNumber === choice) ?? { seasonNumber: choice, name: '' })}`,
          }),
        );
      if (leavesPage(choice) && r.deleted > 0) navigate(type === 'movie' ? '/movies' : '/shows', { replace: true });
      void qc.invalidateQueries();
    },
    onError: (err) => toast.error(err),
  });
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="grid size-12 place-items-center rounded-full border border-line bg-surface/70 text-muted hover:text-ink"
        aria-label={t('adminItem.moreActions')}
        aria-expanded={open}
      >
        {refresh.isPending ? <RefreshCw className="size-5 animate-spin" /> : <MoreHorizontal className="size-5" />}
      </button>
      {open && (
        <div ref={menuRef} className="absolute left-0 z-20 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-raised py-1 shadow-2xl">
          <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-line" onClick={() => { setOpen(false); setPicking(true); }}>
            <Layers className="size-4 text-muted" /> {t('adminItem.addToCollection')}
          </button>
          <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-line" onClick={() => { setOpen(false); setFix(true); }}>
            <Wand2 className="size-4 text-muted" /> {t('adminItem.fixMatch')}
          </button>
          <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-line" onClick={() => { setOpen(false); refresh.mutate(); }}>
            <RefreshCw className="size-4 text-muted" /> {t('adminItem.refreshMetadata')}
          </button>
          {arrPage && (
            <a href={arrPage} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-line" onClick={() => setOpen(false)}>
              <ExternalLink className="size-4 text-muted" /> {t(type === 'show' ? 'adminItem.openInSonarr' : 'adminItem.openInRadarr')}
            </a>
          )}
          <button type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-danger hover:bg-line" onClick={() => { setOpen(false); setChoice('all'); setEpisode('season'); setDeleting(true); }}>
            <Trash2 className="size-4" /> {t('adminItem.delete')}
          </button>
        </div>
      )}
      <ConfirmModal open={deleting} title={t('adminItem.deleteTitle', { title })} confirmLabel={t('adminItem.deleteConfirm')} danger loading={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setDeleting(false)}>
        {type === 'show' && seasons.length > 0 && (
          <label className="mb-4 block text-sm">
            <span className="mb-1 block text-ink">{t('adminItem.deleteWhat')}</span>
            <select className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-ink" value={String(choice)} onChange={(e) => { setChoice(e.target.value === 'all' ? 'all' : Number(e.target.value)); setEpisode('season'); }}>
              <option value="all">{t('adminItem.deleteWholeShow')}</option>
              {seasons.map((x) => (
                <option key={x.seasonNumber} value={x.seasonNumber}>{seasonName(x)}</option>
              ))}
            </select>
          </label>
        )}
        {type === 'show' && choice !== 'all' && episodes.length > 0 && (
          <label className="mb-4 block text-sm">
            <span className="mb-1 block text-ink">{t('adminItem.deleteEpisode')}</span>
            <select className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-ink" value={String(episode)} onChange={(e) => setEpisode(e.target.value === 'season' ? 'season' : Number(e.target.value))}>
              <option value="season">{t('adminItem.deleteWholeSeason')}</option>
              {episodes.map((e) => (
                <option key={e.id} value={e.id}>{`${episodeCode(e.seasonNumber, e.episodeNumber)}${e.title ? ` · ${e.title}` : ''}`}</option>
              ))}
            </select>
          </label>
        )}
        <p>{t(picked ? 'adminItem.deleteEpisodeBody' : 'adminItem.deleteBody')}</p>
      </ConfirmModal>
      {picking && <CollectionPicker type={type} id={id} current={collections} onClose={() => setPicking(false)} />}
      {fix && <FixMatchModal open onClose={() => setFix(false)} type={type} id={id} initialQuery={query} initialYear={year} onMatched={onMatched} />}
    </div>
  );
}
