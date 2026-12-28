import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cloud, ExternalLink, House, Network, Radio, RefreshCw, Unlink } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/Button';
import { ConfirmModal } from '../../components/Modal';
import { ErrorState, PageLoader } from '../../components/States';
import { toast } from '../../components/Toast';
import { useT, type MessageKey } from '../../i18n';

export interface CloudStatus {
  enabled: boolean;
  account: string | null;
  code: { code: string; expiresAt: number; linkUrl: string } | null;
  serviceUrl: string;
  relay: { enabled: boolean; url: string | null; connected: boolean; error: 'refused' | 'subscription' | 'unreachable' | 'closed' | null; allowed: boolean };
  directAccess?: {
    configured: boolean;
    hostname: string;
    port: number;
    dnsReady: boolean;
    tlsReady: boolean;
    portOpen: boolean;
    url: string | null;
    /** Why it is not ready, as vidalune.com saw it at the last report. */
    problem?: 'token' | 'cloudflare' | 'no-public-ip' | 'port' | null;
    /** The server's own name on the home network (its home address, with a certificate). */
    home?: { dnsReady: boolean; tlsReady: boolean; url: string | null } | null;
  } | null;
  /** The server's address on the home network, and how it was found (null: not found yet). */
  homeAddress?: { address: string; source: 'manual' | 'network' | 'browser' } | null;
  /** Since when this server cannot reach vidalune.com (null: the last report got through). */
  unreachableSince?: number | null;
  /** Playing away from home works (linked, and the owner has remote access). */
  remoteAccess: boolean;
  /** Networks that also count as home. */
  homeNetworks: string[];
}

export interface DirectPortStatus {
  publicPort: number;
  internalPort: number;
}

const KEY = ['admin', 'cloud'];

/** What to say when DNS is not ready, by the reason vidalune.com gave. */
const DNS_PROBLEM: Record<string, MessageKey> = {
  token: 'cloud.directDnsServiceSide',
  cloudflare: 'cloud.directDnsServiceSide',
  'no-public-ip': 'cloud.directNoPublicIp',
};

/** Configure the public media port for manual router forwarding. */
function DirectConnectionSection({ access, unreachableSince }: { access: CloudStatus['directAccess']; unreachableSince?: number | null }) {
  const { t, lang } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'direct-port'], queryFn: () => api.get<DirectPortStatus>('/api/admin/direct-port') });
  const [port, setPort] = useState<string | null>(null);
  const done = (s: DirectPortStatus) => {
    qc.setQueryData(['admin', 'direct-port'], s);
    setPort(null);
  };
  const save = useMutation({ mutationFn: (body: { publicPort: number }) => api.put<DirectPortStatus>('/api/admin/direct-port', body), onSuccess: done, onError: (e) => toast.error(e) });
  if (!q.data) return null;
  const chosen = Number(port ?? q.data.publicPort);
  const valid = Number.isInteger(chosen) && chosen >= 1024 && chosen <= 65535;
  return (
    <section className="panel space-y-3 p-5" aria-labelledby="direct-title">
      <h2 id="direct-title" className="flex items-center gap-2 font-display text-lg font-semibold">
        <Network className="size-5 text-accent" aria-hidden="true" />
        {t('cloud.directTitle')}
      </h2>
      <p className="text-sm text-muted">{t('cloud.directPortIntro', { port: q.data.internalPort })}</p>
      {unreachableSince ? <p className="text-sm text-amber" role="status">{t('cloud.directServiceUnreachable', { since: new Date(unreachableSince).toLocaleString(lang) })}</p> : null}
      {access && (
        <div className="space-y-2 border-t border-line/60 pt-3 text-sm" role="status" aria-live="polite">
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-3">
            <div><dt className="text-faint">{t('cloud.directDns')}</dt><dd>{!access.configured ? t('cloud.directNotConfigured') : access.dnsReady ? t('cloud.directReady') : t('cloud.directWaiting')}</dd></div>
            <div><dt className="text-faint">{t('cloud.directTls')}</dt><dd>{access.tlsReady ? t('cloud.directReady') : t('cloud.directWaiting')}</dd></div>
            <div><dt className="text-faint">{t('cloud.directReachability')}</dt><dd>{access.portOpen ? t('cloud.directReady') : t('cloud.directNotReachable')}</dd></div>
          </dl>
          {!access.configured ? <p className="text-amber">{t('cloud.directDnsNotConfigured')}</p>
            : !access.dnsReady ? <p className="text-amber">{t(DNS_PROBLEM[access.problem ?? ''] ?? 'cloud.directDnsWaiting')}</p>
              : !access.tlsReady ? <p className="text-amber">{t('cloud.directTlsWaiting')}</p>
                : !access.portOpen ? <p className="text-amber">{t('cloud.directPortNotReachable', { publicPort: q.data.publicPort, internalPort: q.data.internalPort })}</p>
                  : <p className="text-ok">{t('cloud.directReady')}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="label" htmlFor="direct-port">{t('cloud.directPort')}</label>
          <input id="direct-port" className="input w-32" type="number" min={1024} max={65535} value={port ?? String(q.data.publicPort)} onChange={(e) => setPort(e.target.value)} />
        </div>
        {port !== null && (
          <Button size="sm" variant="secondary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate({ publicPort: chosen })}>{t('common.save')}</Button>
        )}
      </div>
    </section>
  );
}

const HOME_SOURCE: Record<string, MessageKey> = {
  manual: 'cloud.homeSourceManual',
  network: 'cloud.homeSourceNetwork',
  browser: 'cloud.homeSourceBrowser',
};

/**
 * At home: the address the server is found at on the home network (found by itself; set by hand
 * only when that does not work), and whether apps and browsers at home can stream from it.
 */
function HomeAddressSection({ status, onDone }: { status: CloudStatus; onDone: (s: CloudStatus) => void }) {
  const { t } = useT();
  const [address, setAddress] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (value: string) => api.put<CloudStatus>('/api/admin/cloud/home-address', { address: value }),
    onSuccess: (s) => {
      onDone(s);
      setAddress(null);
      toast.success(t('cloud.homeAddressSaved'));
    },
    onError: (e) => toast.error(e),
  });
  const found = status.homeAddress;
  const home = status.directAccess?.home;
  const manual = found?.source === 'manual';
  const typed = (address ?? '').trim();
  const valid = typed === '' || /^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)(?:\.\d{1,3}){2,3}$/.test(typed);
  return (
    <section className="panel space-y-3 p-5" aria-labelledby="home-address-title">
      <h2 id="home-address-title" className="flex items-center gap-2 font-display text-lg font-semibold">
        <House className="size-5 text-accent" aria-hidden="true" />
        {t('cloud.homeAddressTitle')}
      </h2>
      <p className="text-sm text-muted">{t('cloud.homeAddressIntro')}</p>
      <div className="space-y-1 text-sm" role="status" aria-live="polite">
        {found
          ? <p><span className="font-medium">{found.address}</span> <span className="text-faint">({t(HOME_SOURCE[found.source]!)})</span></p>
          : <p className="text-amber">{t('cloud.homeAddressNotFound')}</p>}
        {found && status.account && (
          home?.url ? <p className="text-ok">{t('cloud.homeAddressReady')}</p>
            : <p className="text-faint">{t(home?.dnsReady ? 'cloud.homeAddressCertificate' : 'cloud.homeAddressWaiting')}</p>
        )}
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate(typed);
        }}
      >
        <div>
          <label className="label" htmlFor="home-address">{t('cloud.homeAddressManual')}</label>
          <input id="home-address" className="input w-44 font-mono text-sm" inputMode="decimal" placeholder={found && !manual ? found.address : '192.168.1.10'} value={address ?? (manual ? found!.address : '')} onChange={(e) => setAddress(e.target.value)} />
        </div>
        {address !== null && <Button type="submit" size="sm" variant="secondary" disabled={!valid} loading={save.isPending}>{t('common.save')}</Button>}
        {manual && address === null && <Button type="button" size="sm" variant="ghost" loading={save.isPending} onClick={() => save.mutate('')}>{t('cloud.homeAddressAutomatic')}</Button>}
      </form>
      <p className="text-xs text-faint">{t('cloud.homeAddressHint')}</p>
    </section>
  );
}

/** Admin → Vidalune account: link this server to an account (opt-in). */
/** Admin → Vidalune account; Quick Setup shows one half of it at a time (`part`). */
export function CloudPage({ part }: { part?: 'account' | 'remote' } = {}) {
  const { t, lang } = useT();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<CloudStatus>('/api/admin/cloud') });
  const waiting = !!q.data?.code;
  // While a code is shown, ask the account service now and then whether it was entered.
  useQuery({
    queryKey: [...KEY, 'check'],
    queryFn: async () => {
      const s = await api.post<CloudStatus>('/api/admin/cloud/check');
      if (s.account) toast.success(t('cloud.linkedToast', { account: s.account }));
      qc.setQueryData(KEY, s);
      return s;
    },
    enabled: waiting,
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });
  const onDone = (s: CloudStatus) => qc.setQueryData(KEY, s);
  const link = useMutation({ mutationFn: () => api.post<CloudStatus>('/api/admin/cloud/link'), onSuccess: onDone, onError: (e) => toast.error(e) });
  const relay = useMutation({ mutationFn: (enabled: boolean) => api.post<CloudStatus>('/api/admin/cloud/relay', { enabled }), onSuccess: onDone, onError: (e) => toast.error(e) });
  // While the relay is on but not (yet) connected, look again every few seconds.
  useQuery({
    queryKey: [...KEY, 'relay'],
    queryFn: async () => {
      const s = await api.get<CloudStatus>('/api/admin/cloud');
      qc.setQueryData(KEY, s);
      return s;
    },
    enabled: !!q.data?.relay.enabled && !q.data.relay.connected,
    refetchInterval: 3000,
  });
  const [networks, setNetworks] = useState<string | null>(null);
  const saveNetworks = useMutation({
    mutationFn: (list: string[]) => api.put<CloudStatus>('/api/admin/cloud/home-networks', { networks: list }),
    onSuccess: (s) => {
      onDone(s);
      setNetworks(null);
      toast.success(t('cloud.homeSaved'));
    },
    onError: (e) => toast.error(e),
  });
  const unlink = useMutation({
    mutationFn: () => api.post<CloudStatus>('/api/admin/cloud/unlink'),
    onSuccess: (s) => {
      onDone(s);
      setConfirming(false);
      toast.success(t('cloud.unlinked'));
    },
    onError: (e) => toast.error(e),
  });

  if (q.isLoading) return <PageLoader />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const time = (ms: number) => new Date(ms).toLocaleTimeString(lang === 'nl' ? 'nl-NL' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="max-w-2xl space-y-6">
      {!part && <div className="space-y-2">
        <p className="text-muted">{t('cloud.intro')}</p>
        <p className="text-xs text-faint">{t('cloud.shares')}</p>
      </div>}

      {part !== 'remote' && <section className="panel space-y-4 p-5" aria-live="polite">
        {s.account ? (
          <>
            <p className="flex items-center gap-2 font-medium">
              <Cloud className="size-5 text-accent" aria-hidden="true" />
              {t('cloud.linked', { account: s.account })}
            </p>
            <div className="flex flex-wrap gap-2">
              <a className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm text-accent hover:bg-raised" href={`${s.serviceUrl}/servers`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden="true" />
                {t('cloud.manage')}
              </a>
              <Button variant="ghost" size="sm" icon={<Unlink className="size-4" />} onClick={() => setConfirming(true)}>{t('cloud.unlink')}</Button>
            </div>
          </>
        ) : s.code ? (
          <>
            <h2 className="font-display text-lg font-semibold">{t('cloud.waitingTitle')}</h2>
            <p className="font-mono text-4xl font-semibold tracking-[0.2em]" aria-label={s.code.code.split('').join(' ')}>{s.code.code}</p>
            <p className="text-sm text-muted">{t('cloud.waitingHelp')} {t('cloud.expires', { time: time(s.code.expiresAt) })}</p>
            <div className="flex flex-wrap gap-2">
              <a className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-button px-3 text-sm font-semibold text-button-ink" href={s.code.linkUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-4" aria-hidden="true" />
                {t('cloud.openPage')}
              </a>
              <Button variant="secondary" size="sm" icon={<RefreshCw className="size-4" />} loading={link.isPending} onClick={() => link.mutate()}>{t('cloud.newCode')}</Button>
              <Button variant="ghost" size="sm" onClick={() => unlink.mutate()}>{t('common.cancel')}</Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-muted">{t('cloud.off')}</p>
            <Button icon={<Cloud className="size-4" />} loading={link.isPending} onClick={() => link.mutate()}>{t('cloud.link')}</Button>
          </>
        )}
      </section>}

      {part !== 'account' && s.account && (
        <section className="panel space-y-3 p-5" aria-labelledby="relay-title">
          <h2 id="relay-title" className="flex items-center gap-2 font-display text-lg font-semibold">
            <Radio className="size-5 text-accent" aria-hidden="true" />
            {t('cloud.relayTitle')}
          </h2>
          <p className="text-sm text-muted">{t('cloud.relayIntro')}</p>
          <p className="text-xs text-faint">{t('cloud.relayPrivacy')}</p>
          {!s.relay.allowed && (
            <p className="rounded-lg border border-line bg-raised px-3 py-2 text-sm text-muted" role="status">
              {t('cloud.relaySubscription', { account: s.account })}
            </p>
          )}
          {s.relay.enabled && (
            <div className="space-y-1 text-sm" aria-live="polite">
              {s.relay.url && <p>{t('cloud.relayReachable')}</p>}
              <p className={s.relay.connected ? 'text-ok' : s.relay.error ? 'text-danger' : 'text-muted'}>
                {s.relay.connected ? t('cloud.relayConnected') : s.relay.error ? t(`cloud.relayProblem.${s.relay.error}`) : t('cloud.relayConnecting')}
              </p>
            </div>
          )}
          <Button variant={s.relay.enabled ? 'secondary' : 'primary'} size="sm" loading={relay.isPending} disabled={!s.relay.enabled && !s.relay.allowed} onClick={() => relay.mutate(!s.relay.enabled)}>
            {s.relay.enabled ? t('cloud.relayOff') : t('cloud.relayOn')}
          </Button>
        </section>
      )}

      {!part && <section className="panel space-y-3 p-5" aria-labelledby="remote-title">
        <h2 id="remote-title" className="flex items-center gap-2 font-display text-lg font-semibold">
          <House className="size-5 text-accent" aria-hidden="true" />
          {t('cloud.remoteTitle')}
        </h2>
        <p className={s.remoteAccess ? 'text-sm text-ok' : 'text-sm text-muted'} role="status">
          {s.remoteAccess ? t('cloud.remoteOn') : t('cloud.remoteOff')}
        </p>
        <p className="text-xs text-faint">{t('cloud.remoteHint')}</p>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveNetworks.mutate((networks ?? '').split(/[\s,]+/).map((n) => n.trim()).filter(Boolean));
          }}
        >
          <label className="label" htmlFor="home-networks">{t('cloud.homeNetworks')}</label>
          <textarea
            id="home-networks"
            className="input min-h-20 font-mono text-sm"
            placeholder="100.64.0.0/10"
            value={networks ?? s.homeNetworks.join('\n')}
            onChange={(e) => setNetworks(e.target.value)}
          />
          <p className="text-xs text-faint">{t('cloud.homeNetworksHint')}</p>
          <Button type="submit" size="sm" variant="secondary" loading={saveNetworks.isPending} disabled={networks === null}>{t('common.save')}</Button>
        </form>
      </section>}

      {part !== 'account' && <DirectConnectionSection access={s.directAccess} unreachableSince={s.unreachableSince} />}

      {!part && <HomeAddressSection status={s} onDone={onDone} />}

      <ConfirmModal open={confirming} title={t('cloud.unlinkTitle')} confirmLabel={t('cloud.unlink')} danger loading={unlink.isPending} onConfirm={() => unlink.mutate()} onClose={() => setConfirming(false)}>
        {t('cloud.unlinkConfirm')}
      </ConfirmModal>
    </div>
  );
}
