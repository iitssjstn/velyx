import { useT } from '../../i18n';
import { SeerrSettings } from './SeerrSettings';
import { ArrSettingsPage } from './ArrSettings';
import { RequestHandling } from './RequestHandling';
import { BazarrSettings } from './BazarrSettings';
import { HistoryImport } from './HistoryImport';
import { LidarrSettings } from './LidarrSettings';
import { MusicBrainzSettings } from './MusicBrainzSettings';
import { ListenBrainzSettings } from './ListenBrainzSettings';

/** Admin → Integrations: who takes requests first, then the optional services Vidalune can work with (Seerr, Sonarr, Radarr, Bazarr, and for music Lidarr, MusicBrainz and ListenBrainz). */
export function IntegrationsPage() {
  const { t } = useT();
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{t('admin.integrationsIntro')}</p>
      <RequestHandling />
      <SeerrSettings />
      <ArrSettingsPage />
      <BazarrSettings />
      <LidarrSettings />
      <MusicBrainzSettings />
      <ListenBrainzSettings />
      <HistoryImport />
    </div>
  );
}
