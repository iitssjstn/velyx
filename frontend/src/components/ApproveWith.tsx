import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useT } from '../i18n';
import { ConfirmModal } from './Modal';
import { Spinner } from './States';

/** A quality profile and folder of Radarr/Sonarr for one request, instead of the usual ones. */
export interface RequestChoice {
  qualityProfileId: number;
  rootFolder: string;
}

interface Options {
  profiles: Array<{ id: number; name: string }>;
  folders: Array<{ path: string; freeSpace?: number | null }>;
}
interface RequestSettings {
  radarr: { qualityProfileId: number | null; rootFolder: string };
  sonarr: { qualityProfileId: number | null; rootFolder: string };
}

/**
 * Approves a request that Vidalune sends to Radarr (movie) or Sonarr (show) with another quality
 * profile or folder than the usual ones under Admin → Integrations, for this request only.
 */
export function ApproveWith({
  request,
  loading,
  onApprove,
  onClose,
}: {
  request: { title: string; mediaType: 'movie' | 'tv' } | null;
  loading: boolean;
  onApprove: (choice: RequestChoice) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const service = request?.mediaType === 'tv' ? 'sonarr' : 'radarr';
  const name = service === 'sonarr' ? 'Sonarr' : 'Radarr';
  const saved = useQuery({ queryKey: ['admin', 'requests'], queryFn: () => api.get<RequestSettings>('/api/admin/requests'), enabled: !!request });
  const options = useQuery({ queryKey: ['admin', 'requests', service, 'options'], queryFn: () => api.get<Options>(`/api/admin/requests/${service}/options`), enabled: !!request });
  const [profile, setProfile] = useState('');
  const [folder, setFolder] = useState('');

  // Start from the usual profile and folder.
  const usual = saved.data?.[service];
  useEffect(() => {
    if (!request) return;
    setProfile(usual?.qualityProfileId ? String(usual.qualityProfileId) : '');
    setFolder(usual?.rootFolder ?? '');
  }, [request, usual?.qualityProfileId, usual?.rootFolder]);

  return (
    <ConfirmModal
      open={!!request}
      title={t('requests.approveWithTitle', { title: request?.title ?? '' })}
      confirmLabel={t('requests.approve')}
      loading={loading}
      confirmDisabled={!profile || !folder}
      onConfirm={() => onApprove({ qualityProfileId: Number(profile), rootFolder: folder })}
      onClose={onClose}
    >
      {options.error ? (
        <p className="text-sm text-warn">{(options.error as Error).message}</p>
      ) : !options.data ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-4" /> {t('requests.loadingOptions', { service: name })}
        </p>
      ) : (
        <div className="space-y-3">
          <label className="block">
            <span className="label">{t('requests.profile')}</span>
            <select className="input mt-1 w-full" value={profile} onChange={(e) => setProfile(e.target.value)}>
              <option value="" disabled>—</option>
              {options.data.profiles.map((p) => (
                <option key={p.id} value={String(p.id)}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">{t('requests.folder')}</span>
            <select className="input mt-1 w-full" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="" disabled>—</option>
              {options.data.folders.map((f) => (
                <option key={f.path} value={f.path}>{f.path}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">{t('requests.approveWithHint')}</p>
        </div>
      )}
    </ConfirmModal>
  );
}
