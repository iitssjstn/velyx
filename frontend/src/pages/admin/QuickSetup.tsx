import { useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, CircleAlert, CircleDashed, ListChecks } from 'lucide-react';
import { api } from '../../lib/api';
import type { Library } from '../../lib/types';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';
import { ArrSettingsPage } from './ArrSettings';
import { BazarrSettings } from './BazarrSettings';
import { CloudPage, type CloudStatus } from './Cloud';
import { HistoryImport } from './HistoryImport';
import { LibrariesPanel } from './Libraries';
import { LidarrSettings } from './LidarrSettings';
import { RequestHandling } from './RequestHandling';
import { SeerrSettings } from './SeerrSettings';

export const STEPS = ['libraries', 'account', 'remote', 'services', 'history', 'overview'] as const;
export type Step = (typeof STEPS)[number];
export type State = 'ready' | 'later' | 'action';

interface Guide {
  open: boolean;
  step: Step;
  history: boolean;
  install: 'docker' | 'deb' | 'windows' | 'other';
  mediaRoots: string[];
}

const KEY = ['admin', 'setup-guide'];
const useGuide = () => useQuery({ queryKey: KEY, queryFn: () => api.get<Guide>('/api/admin/setup-guide') });

function useSaveGuide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Pick<Guide, 'open' | 'step' | 'history'>>) => api.put<Guide>('/api/admin/setup-guide', body),
    onSuccess: (data) => qc.setQueryData(KEY, data),
    onError: (err) => toast.error(err),
  });
}

/** On the dashboard of a new server until Quick Setup is finished or put away. */
export function SetupReminder() {
  const { t } = useT();
  const guide = useGuide();
  const save = useSaveGuide();
  if (!guide.data?.open) return null;
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/30 bg-accent/10 px-5 py-4">
      <ListChecks className="size-5 text-accent" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">{t('setup.guide.reminderTitle')}</p>
        <p className="text-muted">{t('setup.guide.reminderText')}</p>
      </div>
      <Button variant="ghost" size="sm" loading={save.isPending} onClick={() => save.mutate({ open: false })}>{t('setup.guide.dismiss')}</Button>
      <Link to="/admin/setup" className="inline-flex h-8 items-center rounded-lg bg-button px-3 text-sm font-semibold text-button-ink">{t('setup.guide.resume')}</Link>
    </section>
  );
}

/** What is set up right now, as the server reports it (not which steps were clicked through). */
function useStates(history: boolean) {
  const { t } = useT();
  const libraries = useQuery({ queryKey: ['libraries'], queryFn: () => api.get<{ libraries: Library[]; mediaRoots: string[] }>('/api/libraries') });
  const cloud = useQuery({ queryKey: ['admin', 'cloud'], queryFn: () => api.get<CloudStatus>('/api/admin/cloud') });
  const seerr = useQuery({ queryKey: ['admin', 'seerr'], queryFn: () => api.get<{ hasKey: boolean }>('/api/admin/seerr') });
  const arr = useQuery({ queryKey: ['admin', 'arr'], queryFn: () => api.get<Record<'sonarr' | 'radarr', { hasKey: boolean }>>('/api/admin/arr') });
  const bazarr = useQuery({ queryKey: ['admin', 'bazarr'], queryFn: () => api.get<{ hasKey: boolean }>('/api/admin/bazarr') });
  const lidarr = useQuery({ queryKey: ['admin', 'lidarr'], queryFn: () => api.get<{ hasKey: boolean }>('/api/admin/lidarr') });

  const unknown = { state: 'later' as State, text: t('setup.guide.state.unknown') };
  const states: Record<Exclude<Step, 'overview'>, { state: State; text: string }> = {
    libraries: unknown,
    account: unknown,
    remote: unknown,
    services: unknown,
    history: history ? { state: 'ready', text: t('setup.guide.state.historyDone') } : { state: 'later', text: t('setup.guide.state.historyLater') },
  };
  if (libraries.data) {
    const all = libraries.data.libraries;
    const broken = all.filter((l) => !l.available || l.lastScanStatus === 'error' || l.lastScanStatus === 'empty');
    states.libraries = !all.length
      ? { state: 'action', text: t('setup.guide.state.noLibraries') }
      : broken.length
        ? { state: 'action', text: t('setup.guide.state.libraryProblem', { names: broken.map((l) => l.name).join(', ') }) }
        : { state: 'ready', text: t('setup.guide.state.librariesReady', { names: all.map((l) => l.name).join(', ') }) };
  }
  if (cloud.data) {
    const c = cloud.data;
    states.account = !c.account
      ? { state: 'later', text: t('setup.guide.state.notLinked') }
      : c.unreachableSince
        ? { state: 'action', text: t('setup.guide.state.unreachable') }
        : { state: 'ready', text: t('setup.guide.state.linked', { account: c.account }) };
    states.remote = !c.account
      ? { state: 'later', text: t('setup.guide.needAccount') }
      : c.directAccess?.dnsReady && c.directAccess.tlsReady && c.directAccess.portOpen
        ? { state: 'ready', text: t('setup.guide.state.remoteReady') }
        : { state: 'later', text: t('setup.guide.state.remoteLater') };
  }
  if (seerr.data || arr.data || bazarr.data || lidarr.data) {
    const names = [
      arr.data?.sonarr?.hasKey && 'Sonarr',
      arr.data?.radarr?.hasKey && 'Radarr',
      seerr.data?.hasKey && 'Seerr',
      bazarr.data?.hasKey && 'Bazarr',
      lidarr.data?.hasKey && 'Lidarr',
    ].filter(Boolean);
    states.services = names.length
      ? { state: 'ready', text: t('setup.guide.state.services', { names: names.join(', ') }) }
      : { state: 'later', text: t('setup.guide.state.noServices') };
  }
  return { states, linked: Boolean(cloud.data?.account) };
}

const LOOK: Record<State, { icon: typeof Check; className: string }> = {
  ready: { icon: Check, className: 'text-ok' },
  later: { icon: CircleDashed, className: 'text-muted' },
  action: { icon: CircleAlert, className: 'text-amber' },
};

/** Admin → Quick Setup: the settings a new server needs, one step at a time, on the same panels as the rest of Admin. */
export function QuickSetupPage() {
  const guide = useGuide();
  if (guide.isLoading) return <PageLoader />;
  if (!guide.data) return <ErrorState error={guide.error} onRetry={() => guide.refetch()} />;
  return <Wizard guide={guide.data} />;
}

function Wizard({ guide }: { guide: Guide }) {
  const { t } = useT();
  const navigate = useNavigate();
  const save = useSaveGuide();
  const { states, linked } = useStates(guide.history);
  const [params, setParams] = useSearchParams();
  // The step is in the address, so the browser's back button goes one step back.
  const step = STEPS.find((s) => s === params.get('step')) ?? guide.step;
  const index = STEPS.indexOf(step);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // A new step starts at its title, also for a keyboard or screen reader.
    heading.current?.focus();
  }, [step]);

  const go = (to: Step) => {
    setParams({ step: to });
    save.mutate({ step: to });
  };
  const finish = () => save.mutate({ open: false, step: 'libraries' }, { onSuccess: () => navigate('/') });

  return (
    <div className="max-w-5xl space-y-6">
      <header>
        <h2 className="font-display text-2xl font-semibold">{t('setup.guide.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('setup.guide.intro')}</p>
      </header>

      <nav aria-label={t('setup.guide.title')}>
        <ol className="flex flex-wrap gap-2">
          {STEPS.map((s, n) => {
            const state = s === 'overview' ? null : states[s].state;
            const Icon = state ? LOOK[state].icon : ListChecks;
            return (
              <li key={s}>
                <button
                  type="button"
                  aria-current={s === step ? 'step' : undefined}
                  onClick={() => go(s)}
                  className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-sm transition ${s === step ? 'border-outline bg-accent/15 font-medium text-ink' : 'border-line/60 text-muted hover:bg-raised hover:text-ink'}`}
                >
                  <Icon className={`size-4 ${state ? LOOK[state].className : ''}`} aria-hidden />
                  {/* On a phone only the current step is named; the others are their number. */}
                  <span className={s === step ? '' : 'hidden sm:inline'}>{t(`setup.guide.steps.${s}`)}</span>
                  {s !== step && <span className="sm:hidden" aria-hidden>{n + 1}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section className="space-y-5" aria-labelledby="setup-step">
        <div>
          <p className="text-xs font-semibold tracking-wider text-faint uppercase">{t('setup.guide.progress', { n: index + 1, total: STEPS.length })}</p>
          <h3 id="setup-step" ref={heading} tabIndex={-1} className="mt-1 font-display text-xl font-semibold outline-none">{t(`setup.guide.steps.${step}`)}</h3>
          <p className="mt-1 max-w-3xl text-muted">{t(`setup.guide.text.${step}`)}</p>
        </div>

        {step === 'libraries' && (
          <>
            <div className="rounded-xl border border-line/60 bg-raised/40 px-5 py-4 text-sm text-muted">
              <p>{t(`setup.guide.folders.${guide.install}`)}</p>
              <p className="mt-2 font-mono text-xs break-words text-faint">{t('setup.guide.visible', { roots: guide.mediaRoots.join(', ') })}</p>
            </div>
            <LibrariesPanel guide />
          </>
        )}
        {step === 'account' && <CloudPage part="account" />}
        {step === 'remote' && (linked ? <CloudPage part="remote" /> : (
          <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-sm text-muted">{t('setup.guide.needAccount')}</p>
            <Button size="sm" variant="secondary" onClick={() => go('account')}>{t('setup.guide.toAccount')}</Button>
          </div>
        ))}
        {step === 'services' && (
          <div className="space-y-6">
            <ArrSettingsPage />
            <RequestHandling />
            <SeerrSettings />
            <BazarrSettings />
            <LidarrSettings />
          </div>
        )}
        {step === 'history' && <HistoryImport onImported={() => save.mutate({ history: true })} />}
        {step === 'overview' && (
          <ul className="panel divide-y divide-line/60">
            {STEPS.filter((s) => s !== 'overview').map((s) => {
              const { state, text } = states[s];
              const { icon: Icon, className } = LOOK[state];
              return (
                <li key={s} className="flex flex-wrap items-center gap-3 p-4">
                  <Icon className={`size-5 shrink-0 ${className}`} aria-hidden />
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium">{t(`setup.guide.steps.${s}`)} <span className={`ml-1 text-xs font-normal ${className}`}>{t(`setup.guide.status.${state}`)}</span></p>
                    <p className="text-sm break-words text-muted">{text}</p>
                  </div>
                  {state !== 'ready' && <Button size="sm" variant="secondary" onClick={() => go(s)}>{t('setup.guide.open', { step: t(`setup.guide.steps.${s}`) })}</Button>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="flex items-center justify-between gap-3 border-t border-line/60 pt-5">
        {index > 0 ? <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => go(STEPS[index - 1])}>{t('setup.guide.back')}</Button> : <span />}
        {step === 'overview' ? (
          <Button icon={<Check className="size-4" />} loading={save.isPending} onClick={finish}>{t('setup.guide.finish')}</Button>
        ) : (
          <Button variant={states[step].state === 'ready' ? 'primary' : 'secondary'} icon={<ArrowRight className="size-4" />} onClick={() => go(STEPS[index + 1])}>
            {t(states[step].state === 'ready' ? 'setup.guide.next' : 'setup.guide.skip')}
          </Button>
        )}
      </div>
    </div>
  );
}
