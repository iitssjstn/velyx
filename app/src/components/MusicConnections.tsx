import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, confirmThen, SmallButton } from './Admin';
import { Hint, OptionList, StatusLine, SwitchRow, useFailed } from './AdminSettings';
import { Button, Field, Loading, styles } from './ui';
import { canSaveService, serviceBody } from '../lib/adminSettings';
import { dialog } from '../lib/dialog';
import { contactOk, discoveryApi, lidarrChoices, perWeekChoices, type ListenBrainzConfig, type LidarrConfig, type LidarrOptions, type MusicBrainzConfig, type MusicBrainzStatus } from '../lib/musicRequests';
import { useSession } from '../lib/session';

/** Lidarr: people can then ask for albums under Music > Requests (as on the website). */
export function LidarrPanel() {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const key = [serverUrl, 'admin', 'lidarr'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<LidarrConfig>('/api/admin/lidarr') });
  const config = q.data;
  const on = !!config?.url && !!config.hasKey;
  const options = useQuery({ queryKey: [...key, 'options', config?.url], queryFn: () => api.get<LidarrOptions>('/api/admin/lidarr/options'), enabled: on });
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  const [quality, setQuality] = useState('');
  const [metadata, setMetadata] = useState('');
  const [folder, setFolder] = useState('');
  useEffect(() => setUrl(config?.url ?? ''), [config?.url]);
  useEffect(() => {
    setQuality(config?.qualityProfileId ? String(config.qualityProfileId) : '');
    setMetadata(config?.metadataProfileId ? String(config.metadataProfileId) : '');
    setFolder(config?.rootFolder ?? '');
  }, [config?.qualityProfileId, config?.metadataProfileId, config?.rootFolder]);
  const save = useMutation({
    mutationFn: (body: object) => api.put<LidarrConfig>('/api/admin/lidarr', body),
    onSuccess: (d, body) => {
      qc.setQueryData(key, d);
      void qc.invalidateQueries({ queryKey: [serverUrl, 'music', 'requests'] });
      setApiKey('');
      setVersion(d.version ?? null);
      dialog.alert('Vidalune', t(!d.hasKey ? 'settings2.lidarr.removed' : 'qualityProfileId' in body ? 'settings2.lidarr.choicesSaved' : 'settings2.lidarr.saved'));
    },
    onError: failed,
  });
  if (q.isLoading) return <Loading />;
  if (!config) return null;
  const choices = options.data;
  return (
    <Card title={t('settings2.lidarr.title')}>
      <Text style={styles.muted}>{t('settings2.lidarr.description')}</Text>
      <StatusLine
        text={on ? (version ? t('settings2.lidarr.onVersion', { version, url: config.url }) : t('settings2.lidarr.on', { url: config.url })) : t('settings2.service.notConnected')}
        tone={on ? 'ok' : 'muted'}
      />
      <Field label={t('settings2.lidarr.url')} value={url} onChangeText={setUrl} placeholder="http://192.168.1.10:8686" keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Field label={t('settings2.lidarr.apiKey')} value={apiKey} onChangeText={setApiKey} placeholder={config.hasKey ? t('settings2.service.keyKept') : ''} secureTextEntry maxLength={200} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.service.save')} busy={save.isPending && !('qualityProfileId' in (save.variables ?? {}))} disabled={!canSaveService(url, apiKey, config.hasKey)} onPress={() => save.mutate(serviceBody(url, apiKey))} />
        {on && <SmallButton label={t('settings2.lidarr.open')} onPress={() => void Linking.openURL(config.url)} />}
        {on && (
          <SmallButton
            label={t('settings2.service.turnOff')}
            danger
            onPress={() => confirmThen(t('settings2.service.turnOffConfirm', { name: 'Lidarr' }), t('settings2.service.turnOff'), t('common.cancel'), () => save.mutate({ url: '' }))}
          />
        )}
      </View>
      {on && choices && (
        <View style={{ gap: 10 }}>
          <Text style={styles.label}>{t('settings2.lidarr.quality')}</Text>
          <OptionList value={quality} onChange={setQuality} options={choices.qualityProfiles.map((p) => ({ value: String(p.id), label: p.name }))} />
          <Text style={styles.label}>{t('settings2.lidarr.metadata')}</Text>
          <OptionList value={metadata} onChange={setMetadata} options={choices.metadataProfiles.map((p) => ({ value: String(p.id), label: p.name }))} />
          <Text style={styles.label}>{t('settings2.lidarr.folder')}</Text>
          <OptionList value={folder} onChange={setFolder} options={choices.rootFolders.map((f) => ({ value: f.path, label: f.path }))} />
          <Button
            label={t('settings2.lidarr.saveChoices')}
            busy={save.isPending && 'qualityProfileId' in (save.variables ?? {})}
            onPress={() => save.mutate(lidarrChoices(config.url, quality ? Number(quality) : null, metadata ? Number(metadata) : null, folder))}
          />
        </View>
      )}
      {on && <StatusLine text={t(config.ready ? 'settings2.lidarr.ready' : 'settings2.lidarr.notReady')} tone={config.ready ? 'ok' : 'warn'} />}
    </Card>
  );
}

/** MusicBrainz: years, genres and missing covers; set up by the administrator with their own contact (as on the website). */
export function MusicBrainzPanel() {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const key = [serverUrl, 'admin', 'musicbrainz'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<MusicBrainzConfig>('/api/admin/musicbrainz'), refetchInterval: (query) => (query.state.data?.status.running ? 5000 : false) });
  const config = q.data;
  const [enabled, setEnabled] = useState(false);
  const [contact, setContact] = useState('');
  const [url, setUrl] = useState('');
  const [covers, setCovers] = useState(true);
  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setContact(config.contact);
    setUrl(config.url);
    setCovers(config.covers);
  }, [config?.enabled, config?.contact, config?.url, config?.covers]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => api.put<MusicBrainzConfig>('/api/admin/musicbrainz', { enabled, contact: contact.trim(), url: url.trim(), covers }),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      dialog.alert('Vidalune', t('settings2.musicbrainz.saved'));
    },
    onError: failed,
  });
  const run = useMutation({
    mutationFn: () => api.post<{ status: MusicBrainzStatus }>('/api/admin/musicbrainz/run'),
    onSuccess: (d) => qc.setQueryData<MusicBrainzConfig>(key, (old) => (old ? { ...old, status: d.status } : old)),
    onError: failed,
  });
  if (q.isLoading) return <Loading />;
  if (!config) return null;
  const s = config.status;
  return (
    <Card title={t('settings2.musicbrainz.title')}>
      <Text style={styles.muted}>{t('settings2.musicbrainz.description')}</Text>
      <SwitchRow label={t('settings2.musicbrainz.on')} value={enabled} onChange={setEnabled} />
      <Field label={t('settings2.musicbrainz.contact')} value={contact} onChangeText={setContact} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={200} />
      <Hint>{t('settings2.musicbrainz.contactHint')}</Hint>
      <Field label={t('settings2.musicbrainz.url')} value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Hint>{t('settings2.musicbrainz.urlHint')}</Hint>
      <SwitchRow label={t('settings2.musicbrainz.covers')} value={covers} onChange={setCovers} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.service.save')} busy={save.isPending} disabled={enabled && !contactOk(contact)} onPress={() => save.mutate()} />
        {config.enabled && <SmallButton label={t('settings2.musicbrainz.run')} busy={run.isPending} disabled={s.running} onPress={() => run.mutate()} />}
      </View>
      {config.enabled && (
        <StatusLine text={s.running ? t('settings2.musicbrainz.running') : t('settings2.musicbrainz.status', { matched: s.matched, albums: s.albums, covers: s.covers, waiting: s.waiting })} />
      )}
      {config.enabled && s.lastError ? <StatusLine text={t('settings2.musicbrainz.error', { error: s.lastError })} tone="warn" /> : null}
    </Card>
  );
}

/** ListenBrainz: similar artists for the radio, and new music for the library through Lidarr (as on the website). */
export function ListenBrainzPanel() {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const lb = discoveryApi(api);
  const key = [serverUrl, 'admin', 'listenbrainz'];
  const q = useQuery({ queryKey: key, queryFn: () => lb.settings() });
  const config = q.data;
  const [enabled, setEnabled] = useState(false);
  const [discover, setDiscover] = useState<ListenBrainzConfig['discover']>('auto');
  const [perWeek, setPerWeek] = useState('10');
  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setDiscover(config.discover);
    setPerWeek(String(config.perWeek));
  }, [config?.enabled, config?.discover, config?.perWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => lb.save({ enabled, discover, perWeek: Number(perWeek) }),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      void qc.invalidateQueries({ queryKey: [serverUrl, 'music', 'discoveries'] });
      dialog.alert('Vidalune', t('settings2.listenbrainz.saved'));
    },
    onError: failed,
  });
  if (q.isLoading) return <Loading />;
  if (!config) return null;
  const s = config.status;
  return (
    <Card title={t('settings2.listenbrainz.title')}>
      <Text style={styles.muted}>{t('settings2.listenbrainz.description')}</Text>
      <SwitchRow label={t('settings2.listenbrainz.on')} value={enabled} onChange={setEnabled} />
      {enabled ? (
        <>
          <Text style={[styles.muted, { fontWeight: '700' }]}>{t('settings2.listenbrainz.discover')}</Text>
          <OptionList
            value={discover}
            onChange={setDiscover}
            options={[
              { value: 'off', label: t('settings2.listenbrainz.discoverOff') },
              { value: 'suggest', label: t('settings2.listenbrainz.discoverSuggest') },
              { value: 'auto', label: t('settings2.listenbrainz.discoverAuto') },
            ]}
          />
          {discover !== 'off' && !s.lidarr ? <StatusLine text={t('settings2.listenbrainz.needsLidarr')} tone="warn" /> : null}
          {discover === 'auto' ? (
            <>
              <Text style={[styles.muted, { fontWeight: '700' }]}>{t('settings2.listenbrainz.perWeek')}</Text>
              <OptionList value={perWeek} onChange={setPerWeek} options={perWeekChoices(Number(perWeek)).map((n) => ({ value: String(n), label: String(n) }))} />
              <Hint>{t('settings2.listenbrainz.perWeekHint')}</Hint>
            </>
          ) : null}
        </>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.save')} busy={save.isPending} onPress={() => save.mutate()} />
      </View>
      {config.enabled ? <StatusLine text={t('settings2.listenbrainz.status', { artists: s.artists, similar: s.similar, sent: s.sentThisWeek })} /> : null}
      {config.enabled && s.error ? <StatusLine text={t('settings2.listenbrainz.error', { error: s.error })} tone="warn" /> : null}
    </Card>
  );
}
