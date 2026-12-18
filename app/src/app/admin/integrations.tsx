import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminScreen, Card, confirmThen, SmallButton } from '../../components/Admin';
import { Hint, OptionList, StatusLine, SwitchRow, useFailed } from '../../components/AdminSettings';
import { Button, ErrorState, Field, Loading, styles } from '../../components/ui';
import { arrBody, arrOpensAt, canSaveRequests, canSaveService, filterItems, requestForm, serviceBody, type ArrItem, type RequestForm, type RequestSettings, type ServiceConfig } from '../../lib/adminSettings';
import { dialog } from '../../lib/dialog';
import { useSession } from '../../lib/session';
import { LidarrPanel, ListenBrainzPanel, MusicBrainzPanel } from '../../components/MusicConnections';
import { canAsk, chosenPairs, guessTarget, SOURCE_NAMES, type HistoryResult, type HistorySource, type HistoryTarget, type HistoryUser } from '../../lib/historyImport';

type ArrService = 'sonarr' | 'radarr';
interface ArrSettings {
  sonarr: ServiceConfig;
  radarr: ServiceConfig;
}

/** Admin → Integrations: Seerr for requests, Sonarr and Radarr, Bazarr for better subtitles, Lidarr and MusicBrainz for music, and watch history from Plex or Jellyfin. Keys are write-only, as on the website. */
export default function Integrations() {
  const { api, t, serverUrl } = useSession();
  const seerr = useQuery({ queryKey: [serverUrl, 'admin', 'seerr'], queryFn: () => api.get<ServiceConfig>('/api/admin/seerr') });
  const arr = useQuery({ queryKey: [serverUrl, 'admin', 'arr'], queryFn: () => api.get<ArrSettings>('/api/admin/arr') });
  const bazarr = useQuery({ queryKey: [serverUrl, 'admin', 'bazarr'], queryFn: () => api.get<ServiceConfig>('/api/admin/bazarr') });
  if (seerr.isLoading || arr.isLoading || bazarr.isLoading) return <Loading />;
  if (!seerr.data || !arr.data || !bazarr.data) return <ErrorState error={seerr.error ?? arr.error ?? bazarr.error} onRetry={() => void Promise.all([seerr.refetch(), arr.refetch(), bazarr.refetch()])} />;
  return (
    <AdminScreen
      title={t('admin.integrations')}
      refreshing={seerr.isRefetching || arr.isRefetching || bazarr.isRefetching}
      onRefresh={() => {
        void seerr.refetch();
        void arr.refetch();
        void bazarr.refetch();
      }}
    >
      <Text style={styles.muted}>{t('settings2.integrations.intro')}</Text>
      <RequestPanel />
      <SeerrPanel config={seerr.data} />
      <Text style={styles.muted}>{t('settings2.arr.intro')}</Text>
      <ArrPanel service="sonarr" config={arr.data.sonarr} />
      <ArrPanel service="radarr" config={arr.data.radarr} />
      <BazarrPanel config={bazarr.data} />
      <LidarrPanel />
      <MusicBrainzPanel />
      <ListenBrainzPanel />
      <HistoryPanel />
    </AdminScreen>
  );
}

/** Who handles requests: Seerr, or Vidalune itself with Radarr and Sonarr (as on the website). */
function RequestPanel() {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const key = [serverUrl, 'admin', 'requests', 'handling'];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<RequestSettings>('/api/admin/requests') });
  const [form, setForm] = useState<RequestForm | null>(null);
  const save = useMutation({
    mutationFn: (body: RequestForm) => api.put<RequestSettings>('/api/admin/requests', body),
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      void qc.invalidateQueries({ queryKey: [serverUrl, 'seerr'] });
      setForm(null);
      dialog.alert('Vidalune', d.imported ? t('settings2.requests.imported', { count: d.imported }) : t('settings2.requests.saved'));
    },
    onError: failed,
  });
  if (!q.data) return null;
  const d = q.data;
  const f = form ?? requestForm(d);
  const set = (patch: Partial<RequestForm>) => setForm({ ...f, ...patch });
  return (
    <Card title={t('settings2.requests.title')}>
      <Text style={styles.muted}>{t('settings2.requests.description')}</Text>
      <OptionList
        value={f.via}
        options={[
          { value: 'seerr', label: t('settings2.requests.viaSeerr'), note: d.seerr ? null : t('settings2.requests.noSeerr') },
          { value: 'vidalune', label: t('settings2.requests.viaVidalune'), note: !d.catalog && !d.seerr ? t('settings2.requests.noCatalog') : null },
        ]}
        onChange={(via) => set({ via })}
      />
      {f.via === 'vidalune' && (
        <>
          {(['radarr', 'sonarr'] as const).map((s) => (
            <RequestTargetRows key={s} service={s} connected={d[s].connected} value={f[s]} onChange={(v) => set({ [s]: v })} />
          ))}
          <SwitchRow label={t('settings2.requests.autoApprove')} hint={t('settings2.requests.autoApproveHint')} value={f.autoApprove} onChange={(autoApprove) => set({ autoApprove })} />
        </>
      )}
      <Button label={t('settings2.service.save')} busy={save.isPending} disabled={!form || !canSaveRequests(f, d)} onPress={() => save.mutate(f)} />
    </Card>
  );
}

function RequestTargetRows({ service, connected, value, onChange }: { service: ArrService; connected: boolean; value: RequestForm['radarr']; onChange: (v: RequestForm['radarr']) => void }) {
  const { api, t, serverUrl } = useSession();
  const name = service === 'sonarr' ? 'Sonarr' : 'Radarr';
  const o = useQuery({
    queryKey: [serverUrl, 'admin', 'requests', service, 'options'],
    queryFn: () => api.get<{ profiles: Array<{ id: number; name: string }>; folders: Array<{ path: string }> }>(`/api/admin/requests/${service}/options`),
    enabled: connected,
    retry: false,
  });
  return (
    <View style={{ gap: 8 }}>
      <Text style={[styles.body, { fontWeight: '600' }]}>{name}</Text>
      {!connected ? (
        <Hint>{t('settings2.requests.notConnected', { name })}</Hint>
      ) : o.isError ? (
        <StatusLine text={t('settings2.requests.loadFailed', { name })} tone="danger" />
      ) : o.data ? (
        <>
          <Hint>{t('settings2.requests.profile')}</Hint>
          <OptionList value={String(value.qualityProfileId ?? '')} options={o.data.profiles.map((p) => ({ value: String(p.id), label: p.name }))} onChange={(id) => onChange({ ...value, qualityProfileId: Number(id) })} />
          <Hint>{t('settings2.requests.folder')}</Hint>
          <OptionList value={value.rootFolder} options={o.data.folders.map((x) => ({ value: x.path, label: x.path }))} onChange={(rootFolder) => onChange({ ...value, rootFolder })} />
          {value.qualityProfileId && value.rootFolder ? <StatusLine text={t('settings2.requests.ready', { name })} tone="ok" /> : null}
        </>
      ) : (
        <StatusLine text={t('settings2.arr.loadingItems')} />
      )}
    </View>
  );
}

function SeerrPanel({ config }: { config: ServiceConfig }) {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const [url, setUrl] = useState(config.url);
  const [apiKey, setApiKey] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => setUrl(config.url), [config.url]);
  const save = useMutation({
    mutationFn: (body: { url: string; apiKey?: string }) => api.put<ServiceConfig>('/api/admin/seerr', body),
    onSuccess: (d) => {
      qc.setQueryData([serverUrl, 'admin', 'seerr'], d);
      // Rows, search and Requests depend on whether Seerr is there.
      void qc.invalidateQueries({ queryKey: [serverUrl, 'seerr'] });
      setApiKey('');
      setVersion(d.version ?? null);
      dialog.alert('Vidalune', t(d.hasKey ? 'settings2.seerr.saved' : 'settings2.seerr.removed'));
    },
    onError: failed,
  });
  const on = !!config.url && config.hasKey;
  return (
    <Card title={t('settings2.seerr.title')}>
      <Text style={styles.muted}>{t('settings2.seerr.description')}</Text>
      <StatusLine
        text={on ? (version ? t('settings2.seerr.onVersion', { version, url: config.url }) : t('settings2.seerr.on', { url: config.url })) : t('settings2.service.notConnected')}
        tone={on ? 'ok' : 'muted'}
      />
      <Field label={t('settings2.seerr.url')} value={url} onChangeText={setUrl} placeholder="http://192.168.1.10:5055" keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Field label={t('settings2.seerr.apiKey')} value={apiKey} onChangeText={setApiKey} placeholder={config.hasKey ? t('settings2.service.keyKept') : ''} secureTextEntry maxLength={200} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.service.save')} busy={save.isPending && save.variables?.url !== ''} disabled={!canSaveService(url, apiKey, config.hasKey)} onPress={() => save.mutate(serviceBody(url, apiKey))} />
        {on && (
          <SmallButton
            label={t('settings2.service.turnOff')}
            danger
            busy={save.isPending && save.variables?.url === ''}
            onPress={() => confirmThen(t('settings2.service.turnOffConfirm', { name: 'Seerr' }), t('settings2.service.turnOff'), t('common.cancel'), () => save.mutate({ url: '' }))}
          />
        )}
      </View>
    </Card>
  );
}

function ArrPanel({ service, config }: { service: ArrService; config: ServiceConfig }) {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const name = service === 'sonarr' ? 'Sonarr' : 'Radarr';
  const itemsKey = [serverUrl, 'admin', 'arr', service, 'items'];
  const [url, setUrl] = useState(config.url);
  const [webUrl, setWebUrl] = useState(config.webUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [filter, setFilter] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => setUrl(config.url), [config.url]);
  useEffect(() => setWebUrl(config.webUrl ?? ''), [config.webUrl]);
  const connected = config.hasKey && !!config.url;
  const opensAt = arrOpensAt(config);
  const items = useQuery({ queryKey: itemsKey, queryFn: () => api.get<{ items: ArrItem[] }>(`/api/admin/arr/${service}/items`), enabled: connected });
  const save = useMutation({
    mutationFn: (body: { url: string; apiKey?: string; webUrl?: string }) => api.put<ServiceConfig>(`/api/admin/arr/${service}`, body),
    onSuccess: (r) => {
      qc.setQueryData<ArrSettings>([serverUrl, 'admin', 'arr'], (prev) => (prev ? { ...prev, [service]: { url: r.url, hasKey: r.hasKey, webUrl: r.webUrl ?? '', opensAt: r.opensAt } } : prev));
      void qc.invalidateQueries({ queryKey: itemsKey });
      void qc.invalidateQueries({ queryKey: [serverUrl, 'admin', 'arr', 'link'] });
      setUrl(r.url);
      setWebUrl(r.webUrl ?? '');
      setApiKey('');
      setVersion(r.version ?? null);
      dialog.alert('Vidalune', t(r.hasKey ? 'settings2.arr.saved' : 'settings2.arr.turnedOff'));
    },
    onError: failed,
  });
  const test = useMutation({
    mutationFn: () => api.post<{ version: string | null }>(`/api/admin/arr/${service}/test`),
    onSuccess: (r) => {
      setVersion(r.version);
      void items.refetch();
      dialog.alert('Vidalune', r.version ? t('settings2.arr.connectedVersion', { version: r.version }) : t('settings2.arr.connected'));
    },
    onError: (e) => {
      setVersion(null);
      failed(e);
    },
  });
  const remove = useMutation({
    mutationFn: ({ item, files }: { item: ArrItem; files: boolean }) => api.del(`/api/admin/arr/${service}/items/${item.id}?deleteFiles=${files}`),
    onSuccess: () => {
      void items.refetch();
      dialog.alert('Vidalune', t('settings2.arr.removed'));
    },
    onError: failed,
  });
  const askRemove = (item: ArrItem) =>
    dialog.alert('Vidalune', t('settings2.arr.confirmText', { title: item.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings2.arr.removeWithFiles'), style: 'destructive', onPress: () => remove.mutate({ item, files: true }) },
      { text: t('settings2.arr.remove'), style: 'destructive', onPress: () => remove.mutate({ item, files: false }) },
    ]);
  const list = items.data?.items ?? [];
  const shown = filterItems(list, filter);
  return (
    <Card title={name} right={connected && opensAt ? <SmallButton label={t('settings2.arr.open')} onPress={() => void Linking.openURL(opensAt)} /> : undefined}>
      <Text style={styles.muted}>{t(service === 'sonarr' ? 'settings2.arr.sonarrDescription' : 'settings2.arr.radarrDescription')}</Text>
      <Field label={t('settings2.arr.url', { name })} value={url} onChangeText={setUrl} placeholder="http://nas:8989" keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Field label={t('settings2.arr.apiKey', { name })} value={apiKey} onChangeText={setApiKey} placeholder={config.hasKey ? t('settings2.service.keyKept') : ''} secureTextEntry maxLength={200} />
      <Field label={t('settings2.arr.webUrl')} value={webUrl} onChangeText={setWebUrl} placeholder={service === 'sonarr' ? 'https://sonarr.example.com' : 'https://radarr.example.com'} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Hint>{t('settings2.arr.webUrlHint', { name })}</Hint>
      {connected && !opensAt && <Hint>{t('settings2.arr.webUrlNeeded', { name })}</Hint>}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.service.save')} busy={save.isPending && save.variables?.url !== ''} disabled={!canSaveService(url, apiKey, config.hasKey)} onPress={() => save.mutate(arrBody(url, apiKey, webUrl))} />
        {config.hasKey && <SmallButton label={t('settings2.arr.test')} busy={test.isPending} onPress={() => test.mutate()} />}
        {config.hasKey && (
          <SmallButton
            label={t('settings2.service.turnOff')}
            danger
            busy={save.isPending && save.variables?.url === ''}
            onPress={() => confirmThen(t('settings2.service.turnOffConfirm', { name }), t('settings2.service.turnOff'), t('common.cancel'), () => save.mutate({ url: '' }))}
          />
        )}
      </View>
      <Hint>{t('settings2.arr.keyPrivacy')}</Hint>
      {config.hasKey && (
        <View style={{ gap: 10 }}>
          {items.isError ? (
            <>
              <StatusLine text={t('settings2.arr.itemsError')} tone="danger" />
              <SmallButton label={t('common.retry')} onPress={() => void items.refetch()} />
            </>
          ) : items.data ? (
            <StatusLine text={version ? t('settings2.arr.connectedVersion', { version }) : t('settings2.arr.connected')} tone="ok" />
          ) : (
            <StatusLine text={t('settings2.arr.loadingItems')} />
          )}
          {list.length > 0 && <Field label={t('settings2.arr.filter')} value={filter} onChangeText={setFilter} autoCapitalize="none" autoCorrect={false} />}
          {items.data && shown.length === 0 && <Text style={styles.muted}>{filter ? t('settings2.arr.noMatches') : t('settings2.arr.noItems')}</Text>}
          {shown.map((item) => (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.body, { fontWeight: '600' }]} numberOfLines={1}>
                  {item.title}
                  {item.year ? <Text style={styles.muted}> {item.year}</Text> : null}
                </Text>
                <Hint>
                  {item.status ?? t('settings2.arr.unknownStatus')} · {item.monitored ? t('settings2.arr.monitored') : t('settings2.arr.notMonitored')}
                </Hint>
              </View>
              <SmallButton label={t('settings2.arr.remove')} danger busy={remove.isPending && remove.variables?.item.id === item.id} onPress={() => askRemove(item)} />
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

/** Bazarr: viewers can then ask it for a better subtitle from the player (as on the website). */
function BazarrPanel({ config }: { config: ServiceConfig }) {
  const { api, t, serverUrl } = useSession();
  const qc = useQueryClient();
  const failed = useFailed();
  const [url, setUrl] = useState(config.url);
  const [apiKey, setApiKey] = useState('');
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => setUrl(config.url), [config.url]);
  const save = useMutation({
    mutationFn: (body: { url: string; apiKey?: string }) => api.put<ServiceConfig>('/api/admin/bazarr', body),
    onSuccess: (d) => {
      qc.setQueryData([serverUrl, 'admin', 'bazarr'], d);
      void qc.invalidateQueries({ queryKey: [serverUrl, 'improve-subtitles'] });
      setApiKey('');
      setVersion(d.version ?? null);
      dialog.alert('Vidalune', t(d.hasKey ? 'settings2.bazarr.saved' : 'settings2.bazarr.removed'));
    },
    onError: failed,
  });
  const on = !!config.url && config.hasKey;
  return (
    <Card title={t('settings2.bazarr.title')}>
      <Text style={styles.muted}>{t('settings2.bazarr.description')}</Text>
      <StatusLine
        text={on ? (version ? t('settings2.bazarr.onVersion', { version, url: config.url }) : t('settings2.bazarr.on', { url: config.url })) : t('settings2.service.notConnected')}
        tone={on ? 'ok' : 'muted'}
      />
      <Field label={t('settings2.bazarr.url')} value={url} onChangeText={setUrl} placeholder="http://192.168.1.10:6767" keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Field label={t('settings2.bazarr.apiKey')} value={apiKey} onChangeText={setApiKey} placeholder={config.hasKey ? t('settings2.service.keyKept') : ''} secureTextEntry maxLength={200} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Button label={t('settings2.service.save')} busy={save.isPending && save.variables?.url !== ''} disabled={!canSaveService(url, apiKey, config.hasKey)} onPress={() => save.mutate(serviceBody(url, apiKey))} />
        {on && <SmallButton label={t('settings2.bazarr.open')} onPress={() => void Linking.openURL(config.url)} />}
        {on && (
          <SmallButton
            label={t('settings2.service.turnOff')}
            danger
            busy={save.isPending && save.variables?.url === ''}
            onPress={() => confirmThen(t('settings2.service.turnOffConfirm', { name: 'Bazarr' }), t('settings2.service.turnOff'), t('common.cancel'), () => save.mutate({ url: '' }))}
          />
        )}
      </View>
    </Card>
  );
}

/** Watch history from Plex or Jellyfin, as on the website: the token is only used for these requests and never saved. */
function HistoryPanel() {
  const { api, t } = useSession();
  const failed = useFailed();
  const [source, setSource] = useState<HistorySource>('plex');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [people, setPeople] = useState<{ users: HistoryUser[]; targets: HistoryTarget[] } | null>(null);
  const [pairs, setPairs] = useState<Record<string, number | null>>({});
  const [results, setResults] = useState<{ applied: boolean; list: HistoryResult[] } | null>(null);
  const reset = () => {
    setPeople(null);
    setResults(null);
  };
  const connection = () => ({ source, url: url.trim(), token: token.trim() });
  const find = useMutation({
    mutationFn: () => api.post<{ users: HistoryUser[]; targets: HistoryTarget[] }>('/api/admin/history-import/users', connection()),
    onSuccess: (d) => {
      setPeople(d);
      setResults(null);
      setPairs(Object.fromEntries(d.users.map((u) => [u.id, guessTarget(u.name, d.targets)])));
    },
    onError: failed,
  });
  const run = useMutation({
    mutationFn: (apply: boolean) => api.post<{ results: HistoryResult[] }>('/api/admin/history-import', { ...connection(), pairs: chosenPairs(pairs), apply }),
    onSuccess: (d, apply) => {
      setResults({ applied: apply, list: d.results });
      if (apply) dialog.alert('Vidalune', t('settings2.history.done'));
    },
    onError: failed,
  });
  const targetName = (id: number) => {
    const target = people?.targets.find((x) => x.id === id);
    if (!target) return '';
    return target.profileOf ? t('settings2.history.profileOf', { name: target.name, owner: target.profileOf }) : target.name;
  };
  return (
    <Card title={t('settings2.history.title')}>
      <Text style={styles.muted}>{t('settings2.history.description')}</Text>
      <OptionList
        value={source}
        options={(['plex', 'jellyfin'] as const).map((s) => ({ value: s, label: SOURCE_NAMES[s] }))}
        onChange={(s) => {
          setSource(s);
          reset();
        }}
      />
      <Field label={t('settings2.history.url')} value={url} onChangeText={(v) => { setUrl(v); reset(); }} placeholder={source === 'plex' ? 'http://192.168.1.10:32400' : 'http://192.168.1.10:8096'} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />
      <Field label={t(source === 'plex' ? 'settings2.history.plexToken' : 'settings2.history.jellyfinToken')} value={token} onChangeText={(v) => { setToken(v); reset(); }} secureTextEntry maxLength={300} />
      <Hint>{t(source === 'plex' ? 'settings2.history.plexHint' : 'settings2.history.jellyfinHint')}</Hint>
      <Button label={t('settings2.history.findUsers')} busy={find.isPending} disabled={!canAsk(url, token)} onPress={() => find.mutate()} />
      {people && people.users.length === 0 && <Text style={styles.muted}>{t('settings2.history.noUsers')}</Text>}
      {people?.users.map((u) => (
        <View key={u.id} style={{ gap: 6 }}>
          <Text style={styles.body}>{u.name}</Text>
          {!u.full && <Hint>{t('settings2.history.onlyWatched')}</Hint>}
          <OptionList
            value={String(pairs[u.id] ?? '')}
            options={[{ value: '', label: t('settings2.history.skip') }, ...people.targets.map((target) => ({ value: String(target.id), label: targetName(target.id) }))]}
            onChange={(v) => {
              setPairs({ ...pairs, [u.id]: v ? Number(v) : null });
              setResults(null);
            }}
          />
        </View>
      ))}
      {people && people.users.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <SmallButton label={t('settings2.history.preview')} busy={run.isPending && run.variables === false} disabled={!chosenPairs(pairs).length || run.isPending} onPress={() => run.mutate(false)} />
          <Button label={t('settings2.history.import')} busy={run.isPending && run.variables === true} disabled={!results || results.applied || run.isPending} onPress={() => run.mutate(true)} />
        </View>
      )}
      {results && (
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Text style={styles.body}>{t(results.applied ? 'settings2.history.doneTitle' : 'settings2.history.previewTitle')}</Text>
          {results.list.map((r) => (
            <View key={`${r.from}-${r.to}`} style={{ gap: 2 }}>
              <Text style={styles.body}>
                {people?.users.find((u) => u.id === r.from)?.name} → {targetName(r.to)}
              </Text>
              <Text style={styles.muted}>{t('settings2.history.counts', { movies: r.movies, episodes: r.episodes, inProgress: r.inProgress })}</Text>
              {r.unchanged > 0 && <Text style={styles.muted}>{t('settings2.history.unchanged', { n: r.unchanged })}</Text>}
              {r.missing > 0 && <Hint>{t('settings2.history.missing', { n: r.missing })}: {r.missingTitles.join(', ')}{r.missing > r.missingTitles.length ? ', …' : ''}</Hint>}
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}
