import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

type Source = 'plex' | 'jellyfin';
interface SourceUser { id: string; name: string; full: boolean }
interface Target { id: number; name: string; profileOf: string | null }
interface Result { from: string; to: number; movies: number; episodes: number; inProgress: number; unchanged: number; missing: number; missingTitles: string[] }

const NAMES: Record<Source, string> = { plex: 'Plex', jellyfin: 'Jellyfin' };

/** The Vidalune account or profile with the same name as the person on the other server, if there is one. */
export function guessTarget(name: string, targets: Target[]): number | null {
  const key = name.trim().toLowerCase();
  const hit = targets.find((t) => !t.profileOf && t.name.toLowerCase() === key) ?? targets.find((t) => t.name.toLowerCase() === key);
  return hit?.id ?? null;
}

/**
 * Admin → Integrations → "Bring your watch history": people moving from Plex or Jellyfin keep what they
 * watched. The token is sent with each request and never saved.
 */
export function HistoryImport({ onImported }: { onImported?: () => void } = {}) {
  const { t } = useT();
  const [source, setSource] = useState<Source>('plex');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [people, setPeople] = useState<{ users: SourceUser[]; targets: Target[] } | null>(null);
  const [pairs, setPairs] = useState<Record<string, number | null>>({});
  const [results, setResults] = useState<{ applied: boolean; list: Result[] } | null>(null);

  const reset = () => {
    setPeople(null);
    setResults(null);
  };
  const connection = () => ({ source, url: url.trim(), token: token.trim() });
  const chosen = () => Object.entries(pairs).filter(([, to]) => to !== null).map(([from, to]) => ({ from, to: to! }));

  const find = useMutation({
    mutationFn: () => api.post<{ users: SourceUser[]; targets: Target[] }>('/api/admin/history-import/users', connection()),
    onSuccess: (data) => {
      setPeople(data);
      setResults(null);
      setPairs(Object.fromEntries(data.users.map((u) => [u.id, guessTarget(u.name, data.targets)])));
    },
    onError: (error) => toast.error(error),
  });
  const run = useMutation({
    mutationFn: (apply: boolean) => api.post<{ results: Result[] }>('/api/admin/history-import', { ...connection(), pairs: chosen(), apply }),
    onSuccess: (data, apply) => {
      setResults({ applied: apply, list: data.results });
      if (!apply) return;
      toast.success(t('historyImport.done'));
      onImported?.();
    },
    onError: (error) => toast.error(error),
  });

  const name = (id: number) => {
    const target = people?.targets.find((x) => x.id === id);
    if (!target) return '';
    return target.profileOf ? t('historyImport.profileOf', { name: target.name, owner: target.profileOf }) : target.name;
  };
  const ready = url.trim() && token.trim().length >= 8;

  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="history-import-title">
      <header>
        <h2 id="history-import-title" className="flex items-center gap-2 font-display text-lg font-semibold">
          <History className="size-5 text-accent" aria-hidden="true" />{t('historyImport.title')}
        </h2>
        <p className="mt-1 text-sm text-muted">{t('historyImport.description')}</p>
      </header>
      <fieldset className="flex flex-wrap items-center gap-4">
        <legend className="label">{t('historyImport.source')}</legend>
        {(['plex', 'jellyfin'] as const).map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <input type="radio" name="history-source" className="size-4 accent-[var(--color-accent)]" checked={source === s} onChange={() => { setSource(s); reset(); }} />
            {NAMES[s]}
          </label>
        ))}
      </fieldset>
      <form onSubmit={(event) => { event.preventDefault(); if (ready) find.mutate(); }} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="history-url">{t('historyImport.url')}</label>
          <input id="history-url" type="url" className="input" autoComplete="url" maxLength={300} placeholder={t(source === 'plex' ? 'historyImport.plexUrlPlaceholder' : 'historyImport.jellyfinUrlPlaceholder')} value={url} onChange={(event) => { setUrl(event.target.value); reset(); }} />
        </div>
        <div>
          <label className="label" htmlFor="history-token">{t(source === 'plex' ? 'historyImport.plexToken' : 'historyImport.jellyfinToken')}</label>
          <input id="history-token" type="password" className="input font-mono text-sm" autoComplete="off" maxLength={300} value={token} onChange={(event) => { setToken(event.target.value); reset(); }} />
        </div>
        <Button type="submit" size="sm" loading={find.isPending} disabled={!ready}>{t('historyImport.findUsers')}</Button>
      </form>
      <p className="text-xs text-faint">{t(source === 'plex' ? 'historyImport.plexHint' : 'historyImport.jellyfinHint')}</p>

      {people && (
        <div className="space-y-3">
          <h3 className="font-semibold">{t('historyImport.people')}</h3>
          {people.users.length === 0 ? (
            <p className="text-sm text-muted">{t('historyImport.noUsers')}</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {people.users.map((u) => (
                <li key={u.id} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
                  <div>
                    <p className="font-medium">{u.name}</p>
                    {!u.full && <p className="text-xs text-faint">{t('historyImport.onlyWatched')}</p>}
                  </div>
                  <select
                    aria-label={t('historyImport.target') + ': ' + u.name}
                    className="input"
                    value={pairs[u.id] ?? ''}
                    onChange={(e) => { setPairs({ ...pairs, [u.id]: e.target.value ? Number(e.target.value) : null }); setResults(null); }}
                  >
                    <option value="">{t('historyImport.skip')}</option>
                    {people.targets.map((target) => <option key={target.id} value={target.id}>{name(target.id)}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          )}
          {people.users.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={run.isPending && run.variables === false} disabled={!chosen().length || run.isPending} onClick={() => run.mutate(false)}>{t('historyImport.preview')}</Button>
              <Button size="sm" loading={run.isPending && run.variables === true} disabled={!results || results.applied || run.isPending} onClick={() => run.mutate(true)}>{t('historyImport.import')}</Button>
            </div>
          )}
          {!chosen().length && people.users.length > 0 && <p className="text-xs text-faint">{t('historyImport.chooseSomeone')}</p>}
        </div>
      )}

      {results && (
        <div className="space-y-2" role="status">
          <h3 className="font-semibold">{t(results.applied ? 'historyImport.doneTitle' : 'historyImport.previewTitle')}</h3>
          <ul className="space-y-2">
            {results.list.map((r) => (
              <li key={`${r.from}-${r.to}`} className="rounded-lg border border-line p-3 text-sm">
                <p className="font-medium">{people?.users.find((u) => u.id === r.from)?.name} → {name(r.to)}</p>
                <p>{t('historyImport.counts', { movies: r.movies, episodes: r.episodes, inProgress: r.inProgress })}</p>
                {r.unchanged > 0 && <p className="text-muted">{t('historyImport.unchanged', { n: r.unchanged })}</p>}
                {r.missing > 0 && (
                  <details className="text-muted">
                    <summary className="cursor-pointer">{t('historyImport.missing', { n: r.missing })}</summary>
                    <p className="mt-1 text-xs">{t('historyImport.missingList')}: {r.missingTitles.join(', ')}{r.missing > r.missingTitles.length ? ', …' : ''}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
