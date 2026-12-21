import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ServerSettings } from '../../lib/types';
import { Link } from 'react-router-dom';
import { intervalLabel } from '../../lib/format';
import { Button } from '../../components/Button';
import { ErrorState, PageLoader } from '../../components/States';
import { useT } from '../../i18n';
import { useServerSettings } from './useServerSettings';
import { QUALITIES, qualityName, type AppliedQuality } from '../../lib/quality';

/*
 * The parts of the server settings that belong on a page of their own subject (scanning on Libraries,
 * metadata on Metadata, and so on). Each panel saves only its own fields.
 */

const INTERVALS = [0, 60, 180, 360, 720, 1440];

function Check({ checked, onChange, label, hint, disabled, indent, children }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; indent?: boolean; children?: ReactNode }) {
  return (
    <label className={`flex items-start gap-3 text-sm ${indent ? 'pl-7' : ''}`}>
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-faint">{hint}</span>}
        {children}
      </span>
    </label>
  );
}

/** Loads the settings and keeps a form of the fields one panel edits. */
function usePanel<T extends object>(pick: (s: ServerSettings) => T) {
  const { query, save } = useServerSettings();
  const [form, setForm] = useState<T | null>(null);
  useEffect(() => {
    if (query.data) setForm(pick(query.data));
    // `pick` is a fixed field list per panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);
  return { query, save, form, setForm };
}

function PanelState({ query }: { query: ReturnType<typeof useServerSettings>['query'] }) {
  // Loaded, but the form is filled in by the effect right after this render.
  if (query.data) return null;
  if (query.isLoading) return <PageLoader />;
  return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
}

/** Libraries: when and how the libraries are scanned. */
export function ScanSettings() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({
    interval: s.scanIntervalSource === 'settings' ? String(s.scanIntervalMinutes) : '',
    watchFolders: s.watchFolders,
    scanOnStartup: s.scanOnStartup,
    deferScansWhilePlaying: s.deferScansWhilePlaying,
  }));
  if (!query.data || !form) return <PanelState query={query} />;
  const s = query.data;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { interval, ...rest } = form;
    // '' = use SCAN_INTERVAL_MINUTES from the environment
    save.mutate({ ...rest, scanIntervalMinutes: interval === '' ? null : Number(interval) });
  };
  return (
    <form onSubmit={submit} className="panel space-y-4 p-5 sm:p-6" aria-labelledby="scan-settings-title">
      <h2 id="scan-settings-title" className="font-display text-lg font-semibold">{t('server.scanning')}</h2>
      <p className="text-sm text-muted">{t('server.scanningText')}</p>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="interval">{t('dashboard.scheduledScans')}</label>
          <select id="interval" className="input" value={form.interval} onChange={(e) => setForm({ ...form, interval: e.target.value })}>
            <option value="">{t('server.intervalDefault', { interval: intervalLabel(s.scanIntervalDefault).toLowerCase() })}</option>
            {INTERVALS.map((m) => (
              <option key={m} value={m}>{intervalLabel(m)}</option>
            ))}
            {form.interval !== '' && !INTERVALS.includes(Number(form.interval)) && <option value={form.interval}>{intervalLabel(Number(form.interval))}</option>}
          </select>
          <p className="mt-1 text-xs text-faint">{t('server.intervalHint')}</p>
        </div>
      </div>
      <Check checked={form.watchFolders} onChange={(v) => setForm({ ...form, watchFolders: v })} label={t('server.watchFolders')} hint={t('server.watchFoldersHint')} />
      <Check checked={form.scanOnStartup} onChange={(v) => setForm({ ...form, scanOnStartup: v })} label={t('server.scanOnStartup')} hint={t('server.scanOnStartupHint')} />
      <Check checked={form.deferScansWhilePlaying} onChange={(v) => setForm({ ...form, deferScansWhilePlaying: v })} label={t('server.defer')} hint={t('server.deferHint')} />
      <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

/** Metadata: in which language. It comes through vidalune.com, so there is no key to set; the status shows only when
 *  metadata does not come in. */
export function MetadataSettings() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({
    tmdbLanguage: s.tmdbLanguage, includeAdult: s.includeAdult,
    via: !s.tmdb.configured, tmdbKey: '', tvdbKey: '', pin: '',
    mode: s.tvdb?.mode ?? 'off', removeTmdb: false, removeTvdb: false,
  }));
  if (!query.data || !form) return <PanelState query={query} />;
  const s = query.data;
  const showTvdb = s.tvdb?.available === true;
  const working = s.tmdb.configured || s.tmdb.via === 'vidalune';
  return (
    <section className="panel space-y-5 p-5 sm:p-6" aria-labelledby="tmdb-title">
      <div>
        <h2 id="tmdb-title" className="font-display text-lg font-semibold">{t('server.tmdbTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{t('server.tmdbText')}{showTvdb && ` ${t('server.tvdbText')}`}</p>
      </div>
      {!working && (
        <p className="text-sm">
          <span className="text-amber">{s.tmdb.linked ? t('server.tmdbVidaluneOff') : t('server.notConfigured')}</span>
          {!s.tmdb.linked && (
            <>
              {' '}
              <Link to="/admin/cloud" className="text-accent hover:underline">{t('server.linkServer')}</Link>
            </>
          )}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            tmdbLanguage: form.tmdbLanguage.trim(), includeAdult: form.includeAdult,
            ...(form.via !== !s.tmdb.configured ? { tmdbViaVidalune: form.via } : {}),
            ...(!form.via && form.tmdbKey.trim() ? { tmdbApiKey: form.tmdbKey.trim() } : form.via && form.removeTmdb ? { tmdbApiKey: '' } : {}),
            ...(showTvdb && form.mode !== (s.tvdb?.mode ?? 'off') ? { tvdbMode: form.mode } : {}),
            ...(showTvdb && form.mode === 'own' && form.tvdbKey.trim() ? { tvdbApiKey: form.tvdbKey.trim(), tvdbPin: form.pin.trim() } : showTvdb && form.mode !== 'own' && form.removeTvdb ? { tvdbApiKey: '' } : {}),
          }, { onSuccess: () => setForm((old) => old && { ...old, tmdbKey: '', tvdbKey: '', pin: '', removeTmdb: false, removeTvdb: false }) });
        }}
        className="space-y-4"
      >
        <div className={showTvdb ? 'grid gap-4 lg:grid-cols-2' : 'grid gap-4'}>
          <fieldset className="space-y-3 rounded-xl border border-line p-4">
            <legend><a className="text-accent" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">TMDB</a></legend>
            <Check checked={form.via} label={t('server.viaService')} onChange={(via) => setForm({ ...form, via, removeTmdb: false })} />
            {!form.via && <label className="block text-sm">TMDB · {t('server.ownKey')}
              <input className="input" type="password" autoComplete="new-password" value={form.tmdbKey} required={!(s.tmdbLocalKey ?? s.tmdb.configured)} onChange={(e) => setForm({ ...form, tmdbKey: e.target.value })} />
              {(s.tmdbLocalKey ?? s.tmdb.configured) && <span className="text-xs text-muted">{t('server.keepKey')}</span>}
            </label>}
            {form.via && s.tmdbStored && <Check label={t('server.removeKey')} checked={form.removeTmdb} onChange={(removeTmdb) => setForm({ ...form, removeTmdb })} />}
          </fieldset>
          {showTvdb && (
            <fieldset className="space-y-3 rounded-xl border border-line p-4">
              <legend><a className="text-accent" href="https://thetvdb.com/api-information" target="_blank" rel="noreferrer">TheTVDB</a></legend>
              <Check checked={form.mode !== 'off'} label={t('server.enableTvdb')} onChange={(v) => setForm({ ...form, mode: v ? 'vidalune' : 'off', removeTvdb: false })} />
              {form.mode !== 'off' && <Check checked={form.mode === 'vidalune'} label={t('server.viaService')} onChange={(v) => setForm({ ...form, mode: v ? 'vidalune' : 'own', removeTvdb: false })} />}
              {form.mode === 'own' && <>
                <label className="block text-sm">TheTVDB · {t('server.ownKey')}
                  <input className="input" type="password" autoComplete="new-password" required={!s.tvdb?.configured || !!form.pin} value={form.tvdbKey} onChange={(e) => setForm({ ...form, tvdbKey: e.target.value })} />
                  {s.tvdb?.configured && <span className="text-xs text-muted">{t('server.keepKey')}</span>}
                </label>
                <label className="block text-sm">{t('server.tvdbPin')}
                  <input className="input" type="password" autoComplete="new-password" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} />
                </label>
              </>}
              {form.mode !== 'own' && s.tvdb?.configured && <Check label={t('server.removeKey')} checked={form.removeTvdb} onChange={(removeTvdb) => setForm({ ...form, removeTvdb })} />}
            </fieldset>
          )}
        </div>
        {working && !s.tmdb.linked && form.via && <Link className="text-sm text-accent" to="/admin/cloud">{t('server.linkRequired')}</Link>}
        <div className="max-w-sm">
          <label className="label" htmlFor="lang">{t('server.metadataLanguage')}</label>
          <input id="lang" className="input" placeholder="en-US" value={form.tmdbLanguage} onChange={(e) => setForm({ ...form, tmdbLanguage: e.target.value })} />
          <p className="mt-1 text-xs text-faint">{t('server.metadataLanguageHint')}</p>
        </div>
        <Check checked={form.includeAdult} onChange={(v) => setForm({ ...form, includeAdult: v })} label={t('server.includeAdult')} />
        <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
      </form>
    </section>
  );
}

/** Intros & credits: whether and how they are detected, and whether results are shared with vidalune.com. */
export function DetectionSettings() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({ segmentDetection: s.segmentDetection, segmentVideo: s.segmentVideo, shareDetection: s.shareDetection }));
  if (!query.data || !form) return <PanelState query={query} />;
  return (
    <form
      id="detection-settings"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(form);
      }}
      className="panel space-y-4 p-5 sm:p-6"
      aria-labelledby="detection-settings-title"
    >
      <h2 id="detection-settings-title" className="font-display text-lg font-semibold">{t('server.detectionTitle')}</h2>
      <Check checked={form.segmentDetection} onChange={(v) => setForm({ ...form, segmentDetection: v })} label={t('server.segments')} hint={t('server.segmentsHint')} />
      <Check indent checked={form.segmentVideo} disabled={!form.segmentDetection} onChange={(v) => setForm({ ...form, segmentVideo: v })} label={t('server.segmentVideo')} hint={t('server.segmentVideoHint')} />
      <Check indent checked={form.shareDetection} disabled={!form.segmentDetection} onChange={(v) => setForm({ ...form, shareDetection: v })} label={t('server.shareDetection')} hint={t('server.shareDetectionHint')} />
      <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

/** Playback: how far ahead the server converts while someone watches. */
export function AheadSettings() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({ aheadSeconds: String(s.aheadSeconds) }));
  if (!query.data || !form) return <PanelState query={query} />;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ aheadSeconds: Number(form.aheadSeconds) });
      }}
      className="panel space-y-4 p-5 sm:p-6"
      aria-labelledby="ahead-title"
    >
      <h2 id="ahead-title" className="font-display text-lg font-semibold">{t('server.ahead')}</h2>
      <p className="text-sm text-muted">{t('server.aheadText')}</p>
      <div className="max-w-xs">
        <label className="label" htmlFor="ahead">{t('server.aheadSeconds')}</label>
        <input id="ahead" type="number" inputMode="numeric" className="input" required min={30} max={3600} step={1} value={form.aheadSeconds} onChange={(e) => setForm({ aheadSeconds: e.target.value })} />
      </div>
      <p className="text-xs text-faint">{t('server.aheadHint')}</p>
      <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

/** Playback: the most "Automatic" plays away from home (at home always the original). */
export function RemoteQualitySettings() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({ remoteQuality: s.remoteQuality ?? 'original' }));
  if (!query.data || !form) return <PanelState query={query} />;
  const names = { auto: t('player.quality.auto'), original: t('player.quality.original') };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ remoteQuality: form.remoteQuality });
      }}
      className="panel space-y-4 p-5 sm:p-6"
      aria-labelledby="remote-quality-title"
    >
      <h2 id="remote-quality-title" className="font-display text-lg font-semibold">{t('server.remoteQuality')}</h2>
      <div className="max-w-xs">
        <label className="label" htmlFor="remote-quality">{t('player.quality.title')}</label>
        <select id="remote-quality" className="input" value={form.remoteQuality} onChange={(e) => setForm({ remoteQuality: e.target.value as AppliedQuality })}>
          {QUALITIES.filter((q): q is AppliedQuality => q !== 'auto').map((q) => (
            <option key={q} value={q}>{qualityName(q, names)}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-faint">{t('server.remoteQualityHint')}</p>
      <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}

/** Maintenance: when background work may run, what it prepares ahead of time, and intro & credits detection. */
export function MaintenancePage() {
  const { t } = useT();
  const { query, save, form, setForm } = usePanel((s) => ({ maintenanceStart: s.maintenanceStart, maintenanceEnd: s.maintenanceEnd, maintenanceOutside: s.maintenanceOutside, subtitlePrefetch: s.subtitlePrefetch, thumbnails: s.thumbnails }));
  if (!query.data || !form) return <PanelState query={query} />;
  const s = query.data;
  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form);
        }}
        className="panel space-y-4 p-5 sm:p-6"
        aria-labelledby="maintenance-title"
      >
        <h2 id="maintenance-title" className="font-display text-lg font-semibold">{t('server.maintenance')}</h2>
        <p className="text-sm text-muted">{t('server.maintenanceText')}</p>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mstart">{t('server.maintenanceStart')}</label>
            <input id="mstart" type="time" className="input" required value={form.maintenanceStart} onChange={(e) => setForm({ ...form, maintenanceStart: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="mend">{t('server.maintenanceEnd')}</label>
            <input id="mend" type="time" className="input" required value={form.maintenanceEnd} onChange={(e) => setForm({ ...form, maintenanceEnd: e.target.value })} />
          </div>
        </div>
        <p className="text-xs text-faint">{t('server.maintenanceServerTime', { time: s.serverTime, zone: s.serverTimeZone })}</p>
        <Check checked={form.maintenanceOutside} onChange={(v) => setForm({ ...form, maintenanceOutside: v })} label={t('server.maintenanceOutside')} hint={t('server.maintenanceOutsideHint')} />
        <Check checked={form.subtitlePrefetch} onChange={(v) => setForm({ ...form, subtitlePrefetch: v })} label={t('server.subtitlePrefetch')} hint={t('server.subtitlePrefetchHint')}>
          {s.subtitlePrefetch && (
            <span className="block text-xs text-muted">
              {s.subtitlePrefetchStatus.pending > 0 ? t('server.subtitlePrefetchPending', { count: s.subtitlePrefetchStatus.pending }) : t('server.subtitlePrefetchDone')}
            </span>
          )}
          {s.subtitlePrefetch && s.subtitlePrefetchStatus.pending > 0 && s.subtitlePrefetchStatus.waitingFor === 'window' && (
            <span className="block text-xs text-muted">{t('server.subtitlePrefetchWaitsForWindow')}</span>
          )}
        </Check>
        <Check checked={form.thumbnails} onChange={(v) => setForm({ ...form, thumbnails: v })} label={t('server.thumbnails')} hint={t('server.thumbnailsHint')}>
          {s.thumbnails && (
            <span className="block text-xs text-muted">
              {s.thumbnailsStatus.pending > 0 ? t('server.subtitlePrefetchPending', { count: s.thumbnailsStatus.pending }) : t('server.thumbnailsDone')}
            </span>
          )}
          {s.thumbnails && s.thumbnailsStatus.pending > 0 && s.thumbnailsStatus.waitingFor === 'window' && (
            <span className="block text-xs text-muted">{t('server.subtitlePrefetchWaitsForWindow')}</span>
          )}
        </Check>
        <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
      </form>
      <DetectionSettings />
    </div>
  );
}
