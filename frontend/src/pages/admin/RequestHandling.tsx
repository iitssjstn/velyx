import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

type Service = 'radarr' | 'sonarr';
interface Target {
  qualityProfileId: number | null;
  rootFolder: string;
}
export interface RequestSettings {
  via: 'seerr' | 'vidalune';
  autoApprove: boolean;
  radarr: Target & { connected: boolean; ready: boolean };
  sonarr: Target & { connected: boolean; ready: boolean };
  seerr: boolean;
  catalog: boolean;
  imported?: number;
}
interface Options {
  profiles: Array<{ id: number; name: string }>;
  folders: Array<{ path: string; freeSpace: number | null }>;
}

const NAMES: Record<Service, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };

/**
 * Admin → Integrations: who handles requests. Seerr (as before), or Vidalune itself, sending approved
 * requests to Radarr and Sonarr with the profile and folder chosen here.
 */
export function RequestHandling() {
  const { t } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'requests'], queryFn: () => api.get<RequestSettings>('/api/admin/requests') });
  const [form, setForm] = useState<Pick<RequestSettings, 'via' | 'autoApprove'> & Record<Service, Target> | null>(null);
  const save = useMutation({
    mutationFn: (body: Pick<RequestSettings, 'via' | 'autoApprove'> & Record<Service, Target>) => api.put<RequestSettings>('/api/admin/requests', body),
    onSuccess: (d) => {
      qc.setQueryData(['admin', 'requests'], d);
      void qc.invalidateQueries({ queryKey: ['seerr'] });
      setForm(null);
      toast.success(d.imported ? t('requests.handling.imported', { count: d.imported }) : t('requests.handling.saved'));
    },
    onError: (e) => toast.error(e),
  });
  if (!q.data) return null;
  const d = q.data;
  const f = form ?? { via: d.via, autoApprove: d.autoApprove, radarr: { qualityProfileId: d.radarr.qualityProfileId, rootFolder: d.radarr.rootFolder }, sonarr: { qualityProfileId: d.sonarr.qualityProfileId, rootFolder: d.sonarr.rootFolder } };
  const set = (patch: Partial<typeof f>) => setForm({ ...f, ...patch });
  return (
    <section className="panel space-y-4 p-5 sm:p-6" aria-labelledby="request-handling-title">
      <div>
        <h2 id="request-handling-title" className="font-display text-lg font-semibold">{t('requests.handling.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('requests.handling.description')}</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="label">{t('requests.handling.via')}</legend>
        {(['seerr', 'vidalune'] as const).map((v) => (
          <label key={v} className="flex items-center gap-3 text-sm">
            <input type="radio" name="request-via" className="size-4 accent-[var(--color-accent)]" checked={f.via === v} onChange={() => set({ via: v })} />
            {v === 'seerr' ? t('requests.handling.viaSeerr') : t('requests.handling.viaVidalune')}
          </label>
        ))}
        {f.via === 'seerr' && !d.seerr && <p className="text-xs text-faint">{t('requests.handling.noSeerr')}</p>}
        {f.via === 'vidalune' && !d.catalog && !d.seerr && <p className="text-xs text-warn">{t('requests.handling.noCatalog')}</p>}
      </fieldset>
      {f.via === 'vidalune' && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {(['radarr', 'sonarr'] as const).map((s) => (
              <ArrTarget key={s} service={s} connected={d[s].connected} value={f[s]} onChange={(v) => set({ [s]: v })} />
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent)]" checked={f.autoApprove} onChange={(e) => set({ autoApprove: e.target.checked })} />
            <span>
              {t('requests.handling.autoApprove')}
              <span className="block text-xs text-faint">{t('requests.handling.autoApproveHint')}</span>
            </span>
          </label>
        </>
      )}
      <Button onClick={() => save.mutate(f)} loading={save.isPending} disabled={!form}>{t('requests.handling.save')}</Button>
    </section>
  );
}

function ArrTarget({ service, connected, value, onChange }: { service: Service; connected: boolean; value: Target; onChange: (v: Target) => void }) {
  const { t } = useT();
  const name = NAMES[service];
  const o = useQuery({ queryKey: ['admin', 'requests', service, 'options'], queryFn: () => api.get<Options>(`/api/admin/requests/${service}/options`), enabled: connected, retry: false });
  return (
    <div className="space-y-3 rounded-lg border border-line p-4">
      <h3 className="font-semibold">{name}</h3>
      {!connected ? (
        <p className="text-sm text-muted">{t('requests.handling.notConnected', { name })}</p>
      ) : o.isError ? (
        <p className="text-sm text-warn">{t('requests.handling.loadFailed', { name })}</p>
      ) : (
        <>
          <div>
            <label className="label" htmlFor={`${service}-profile`}>{t('requests.handling.profile')}</label>
            <select id={`${service}-profile`} className="input" value={value.qualityProfileId ?? ''} onChange={(e) => onChange({ ...value, qualityProfileId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t('requests.handling.choose')}</option>
              {o.data?.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${service}-folder`}>{t('requests.handling.folder')}</label>
            <select id={`${service}-folder`} className="input" value={value.rootFolder} onChange={(e) => onChange({ ...value, rootFolder: e.target.value })}>
              <option value="">{t('requests.handling.choose')}</option>
              {o.data?.folders.map((x) => <option key={x.path} value={x.path}>{x.path}</option>)}
            </select>
          </div>
          {value.qualityProfileId && value.rootFolder && <p className="text-xs text-ok">{t('requests.handling.ready', { name })}</p>}
        </>
      )}
    </div>
  );
}
