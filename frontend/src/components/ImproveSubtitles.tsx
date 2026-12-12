import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import type { SubtitleOption } from '../lib/types';
import { useT } from '../i18n';
import { Spinner } from './States';
import { toast } from './Toast';

export type ImproveAction = 'search' | 'sync' | 'translate';
export interface ImproveJob {
  action: ImproveAction;
  state: 'running' | 'done' | 'failed';
  language: string | null;
  subtitle: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}
export interface ImproveInfo {
  available: boolean;
  reason?: 'off' | 'unknown';
  languages?: Array<{ code: string; name: string }>;
  subtitles?: Array<{ key: string; label: string; language: string | null }>;
  job: ImproveJob | null;
  result: SubtitleOption | null;
}

/** The language to start with: the viewer's own when Bazarr has it, else the first Bazarr offers. */
export function startLanguage(languages: Array<{ code: string }>, wanted: string | null | undefined): string {
  const short = wanted?.toLowerCase().slice(0, 2);
  return languages.find((l) => l.code.toLowerCase() === short)?.code ?? languages[0]?.code ?? '';
}

/**
 * "Improve subtitle" in the player's subtitle menu, when Bazarr is connected: search again, sync a
 * subtitle next to the video with the sound, or translate it. Bazarr works in the background; once it is
 * done the new (or synced) subtitle is handed to the player with `onResult`.
 */
export function ImproveSubtitles({ fileId, defaultLanguage, onResult }: { fileId: number; defaultLanguage: string | null; onResult: (option: SubtitleOption) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<ImproveAction>('search');
  const [language, setLanguage] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const q = useQuery({
    queryKey: ['improve-subtitles', fileId],
    queryFn: () => api.get<ImproveInfo>(`/api/media/${fileId}/subtitles/improve`),
    staleTime: 60_000,
    retry: false,
    refetchInterval: (query) => (query.state.data?.job?.state === 'running' ? 3000 : false),
  });
  const info = q.data;
  const languages = useMemo(() => info?.languages ?? [], [info?.languages]);
  const subs = useMemo(() => info?.subtitles ?? [], [info?.subtitles]);
  const job = info?.job ?? null;
  const running = job?.state === 'running';

  useEffect(() => {
    if (!language && languages.length) setLanguage(startLanguage(languages, defaultLanguage));
  }, [languages, language, defaultLanguage]);
  useEffect(() => {
    if (subs.length && !subs.some((s) => s.key === subtitle)) setSubtitle(subs[0].key);
  }, [subs, subtitle]);

  // Tell the viewer once a job they saw running is over, and hand the player what it made.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!job) return;
    if (job.state === 'running') {
      seen.current = job.startedAt;
      return;
    }
    if (seen.current !== job.startedAt) return;
    seen.current = null;
    if (job.state === 'failed') toast.error(t('bazarr.failed', { error: job.error ?? '' }));
    else if (info?.result) {
      onResult(info.result);
      toast.success(t(`bazarr.done.${job.action}`));
    } else toast.success(t('bazarr.doneNothing'));
  }, [job, info?.result, onResult, t]);

  const start = useMutation({
    mutationFn: () =>
      api.post<{ job: ImproveJob }>(`/api/media/${fileId}/subtitles/improve`, {
        action,
        ...(action !== 'sync' ? { language } : {}),
        ...(action !== 'search' ? { subtitle } : {}),
      }),
    onSuccess: () => {
      toast.success(t('bazarr.started'));
      void q.refetch();
    },
    onError: (err) => toast.error(err),
  });

  if (!info?.available) return null;
  const from = subs.find((s) => s.key === subtitle);
  const targets = action === 'translate' ? languages.filter((l) => l.code !== from?.language) : languages;
  const needsSubtitle = action !== 'search';
  const ready = !running && !start.isPending && (!needsSubtitle || Boolean(from)) && (action === 'sync' || targets.some((l) => l.code === language));
  const hints: Record<ImproveAction, string> = { search: t('bazarr.searchHint'), sync: t('bazarr.syncHint'), translate: t('bazarr.translateHint') };

  return (
    <section aria-label={t('bazarr.improve')} className="mt-1 border-t border-line/60 pt-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-raised">
        <Wand2 className="size-4 text-accent" aria-hidden="true" />
        <span className="flex-1">{t('bazarr.improve')}</span>
        {running ? <Spinner className="size-4" /> : <ChevronDown className={`size-4 text-faint transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />}
      </button>
      {running && job && <p className="px-4 pb-2 text-xs text-muted" role="status">{t(`bazarr.running.${job.action}`)}</p>}
      {open && (
        <div className="space-y-2 px-4 pt-1 pb-2">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t('bazarr.improve')}>
            {(['search', 'sync', 'translate'] as const).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={action === a} onClick={() => setAction(a)} className={`rounded-full px-2.5 py-1 text-xs ${action === a ? 'bg-button text-button-ink' : 'border border-line text-muted hover:text-ink'}`}>
                {t(`bazarr.${a}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-faint">{hints[action]}</p>
          {needsSubtitle && (subs.length === 0 ? (
            <p className="text-xs text-muted">{t('bazarr.noSubtitles')}</p>
          ) : (
            <label className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-faint">{t('bazarr.subtitle')}</span>
              <select className="min-w-0 flex-1 rounded-md border border-line bg-raised px-1.5 py-1" value={subtitle} onChange={(e) => setSubtitle(e.target.value)}>
                {subs.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
          ))}
          {action !== 'sync' && (
            <label className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-faint">{action === 'translate' ? t('bazarr.to') : t('bazarr.language')}</span>
              <select className="min-w-0 flex-1 rounded-md border border-line bg-raised px-1.5 py-1" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {targets.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" disabled={!ready} onClick={() => start.mutate()} className="w-full rounded-lg bg-button px-3 py-1.5 text-sm text-white shadow-glow disabled:opacity-50">
            {start.isPending ? <Spinner className="mx-auto size-4" /> : t('bazarr.start')}
          </button>
        </div>
      )}
    </section>
  );
}
