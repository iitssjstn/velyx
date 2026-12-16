import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio } from 'lucide-react';
import { discoveryApi, PER_WEEK_CHOICES, type ListenBrainzConfig } from '../../lib/musicRequests';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

type Discover = ListenBrainzConfig['discover'];

/**
 * Admin → Integrations → ListenBrainz: similar artists for the radio, and new music for the library
 * (suggested, or sent to Lidarr by itself up to a limit per week). This server asks ListenBrainz itself.
 */
export function ListenBrainzSettings() {
  const { t } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'listenbrainz'], queryFn: discoveryApi.settings });
  const config = q.data;
  const [enabled, setEnabled] = useState(false);
  const [discover, setDiscover] = useState<Discover>('auto');
  const [perWeek, setPerWeek] = useState(10);
  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setDiscover(config.discover);
    setPerWeek(config.perWeek);
  }, [config?.enabled, config?.discover, config?.perWeek]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => discoveryApi.save({ enabled, discover, perWeek }),
    onSuccess: (result) => {
      qc.setQueryData(['admin', 'listenbrainz'], result);
      void qc.invalidateQueries({ queryKey: ['music', 'discoveries'] });
      toast.success(t('musicConnections.lbSaved'));
    },
    onError: (error) => toast.error(error),
  });

  if (q.isLoading) return <PageLoader />;
  if (q.error || !config) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = config.status;
  const choices = PER_WEEK_CHOICES.includes(perWeek) ? PER_WEEK_CHOICES : [...PER_WEEK_CHOICES, perWeek].sort((a, b) => a - b);
  const options: Array<[Discover, string]> = [
    ['off', t('musicConnections.lbDiscoverOff')],
    ['suggest', t('musicConnections.lbDiscoverSuggest')],
    ['auto', t('musicConnections.lbDiscoverAuto')],
  ];

  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="listenbrainz-title">
      <header>
        <h2 id="listenbrainz-title" className="flex items-center gap-2 font-display text-lg font-semibold">
          <Radio className="size-5 text-accent" aria-hidden="true" />{t('musicConnections.lbTitle')}
        </h2>
        <p className="mt-1 text-sm text-muted">{t('musicConnections.lbDescription')}</p>
      </header>
      <form onSubmit={(event) => { event.preventDefault(); save.mutate(); }} className="space-y-4">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          <span>{t('musicConnections.lbOn')}</span>
        </label>
        <fieldset className="space-y-2" disabled={!enabled}>
          <legend className="label">{t('musicConnections.lbDiscover')}</legend>
          {options.map(([value, label]) => (
            <label key={value} className="flex items-start gap-3 text-sm">
              <input type="radio" name="lb-discover" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={discover === value} onChange={() => setDiscover(value)} />
              <span>{label}</span>
            </label>
          ))}
          {discover !== 'off' && !s.lidarr && <p className="text-xs text-warn">{t('musicConnections.lbNeedsLidarr')}</p>}
        </fieldset>
        {discover === 'auto' && (
          <div className="max-w-xs">
            <label className="label" htmlFor="lb-per-week">{t('musicConnections.lbPerWeek')}</label>
            <select id="lb-per-week" className="input" disabled={!enabled} value={perWeek} onChange={(event) => setPerWeek(Number(event.target.value))}>
              {choices.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <p className="mt-1 text-xs text-faint">{t('musicConnections.lbPerWeekHint')}</p>
          </div>
        )}
        <Button type="submit" size="sm" loading={save.isPending}>{t('musicConnections.save')}</Button>
      </form>
      {config.enabled && (
        <div className="space-y-1 text-sm" role="status">
          <p className="text-muted">{t('musicConnections.lbStatus', { artists: s.artists, similar: s.similar, sent: s.sentThisWeek })}</p>
          {s.error && <p className="text-warn">{t('musicConnections.lbError', { error: s.error })}</p>}
        </div>
      )}
    </section>
  );
}
