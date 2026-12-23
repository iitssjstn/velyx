import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import * as Network from 'expo-network';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { getLocales } from 'expo-localization';
import { createApi, type Api } from './api';
import { createStoredSession } from './storedSession';
import { appUserAgent } from './auth';
import { connectionState, type Connection } from './connection';
import { spotOwner } from './pendingProgress';
import { flushSpots, spots } from './progress';
import { FASTER_TIMEOUT_MS, RECONNECT_EVERY_MS, fasterAddresses, findReachable, reconnectOrder } from './reconnect';
import { pickLanguage, translator, type Language, type Translate } from './i18n';
import type { ServerInfo } from './server';
import { keepsSession, withServerInfo } from './start';
import type { User } from './types';

const STORE_KEY = 'velyx.session';

interface Stored {
  serverUrl: string;
  serverName: string;
  serverVersion: string;
  /** The server's own id, the same at every address (servers from 0.20.59). */
  serverId?: string | null;
  token: string | null;
  user: User | null;
  /** The server as the Vidalune account knows it, when it was opened with that account. */
  cloudServerId?: string | null;
  /** All its addresses (its own and the relay), when opened with the account: tried when one stops answering. */
  addresses?: string[];
}

interface SessionValue {
  ready: boolean;
  serverUrl: string | null;
  serverName: string | null;
  serverVersion: string | null;
  user: User | null;
  signedIn: boolean;
  /** Opened with the Vidalune account (its id there): signed in to with that account alone. */
  cloudServerId: string | null;
  api: Api;
  /** This device's name as the server lists it ("Pixel 8"). */
  deviceName: string;
  appVersion: string;
  t: Translate;
  language: Language;
  setServer(url: string, info: ServerInfo, cloudServerId?: string | null, addresses?: string[]): Promise<void>;
  forgetServer(): Promise<void>;
  signIn(token: string, user: User): Promise<void>;
  /** The account after a change (name, language) — kept on the device too. */
  updateUser(user: User): Promise<void>;
  /** Watches as another profile of this account (its PIN when it has one); everything loads again. */
  switchProfile(id: number, pin?: string): Promise<void>;
  /** The server stopped accepting this device's sign-in (signed out elsewhere, password changed, account disabled). */
  sessionEnded: boolean;
  /** Whether the device is online and the server answers (for the connection banner). */
  connection: Connection;
  /** Ends the session here (and on the server, when it can be reached). */
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0';
const DEVICE_NAME = (Device.modelName ?? Device.deviceName ?? (Platform.OS === 'ios' ? 'iPhone' : 'Android')).slice(0, 64);
export const USER_AGENT = appUserAgent(APP_VERSION, Platform.OS === 'ios' ? 'iOS' : 'Android', Device.osVersion, DEVICE_NAME);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [stored, setStored] = useState<Stored | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [serverReachable, setServerReachable] = useState(true);
  const [deviceOnline, setDeviceOnline] = useState<boolean | null>(null);

  // The device's own network. Lists pause while it is offline and load again when it comes back.
  useEffect(() => {
    const apply = (state: Network.NetworkState) => {
      // Only "no network at all" counts: a home server on Wi-Fi without internet must keep working.
      const online = state.isConnected === false ? false : state.isConnected === true ? true : null;
      setDeviceOnline(online);
      onlineManager.setOnline(online !== false);
    };
    void Network.getNetworkStateAsync().then(apply).catch(() => undefined);
    const sub = Network.addNetworkStateListener(apply);
    return () => sub.remove();
  }, []);

  // Every change starts from the latest session, not from `stored` of the render that made the callback.
  const store = useMemo(
    () =>
      createStoredSession<Stored>(async (next) => {
        setStored(next);
        if (next) await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(next));
        else await SecureStore.deleteItemAsync(STORE_KEY);
      }),
    [],
  );

  useEffect(() => {
    SecureStore.getItemAsync(STORE_KEY)
      .then((raw) => (raw ? (JSON.parse(raw) as Stored) : null))
      .catch(() => null)
      .then((value) => {
        // A server opened by its address (before 0.19.55): forgotten, the Vidalune account opens it now.
        if (value && !keepsSession(value)) {
          void SecureStore.deleteItemAsync(STORE_KEY).catch(() => undefined);
          value = null;
        }
        store.load(value);
        setStored(value);
      })
      .finally(() => setReady(true));
  }, [store]);

  const save = useCallback((next: Stored | null) => store.save(next), [store]);

  // The account's language wins; before signing in, the phone's.
  const language: Language = stored?.user?.language ?? pickLanguage(getLocales().map((l) => l.languageTag));

  const api = useMemo(
    () =>
      createApi({
        baseUrl: stored?.serverUrl ?? '',
        token: stored?.token ?? null,
        userAgent: USER_AGENT,
        language,
        // Signed out elsewhere (or the account was disabled): back to the Vidalune account, which says so.
        onReachable: (reachable) => setServerReachable(reachable),
        onUnauthorized: () => {
          setSessionEnded(true);
          void store.change((s) => ({ ...s, token: null, user: null }));
        },
      }),
    [stored, store, language],
  );

  // The account as the server knows it now (the name or language may have changed on the website).
  const signedIn = Boolean(stored?.token && stored.user);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    api
      .get<{ user: User; profile?: User['profile'] }>('/api/auth/me')
      .then((me) => {
        const user: User = { ...me.user, profile: me.profile ?? null };
        if (alive && stored && JSON.stringify(user) !== JSON.stringify(stored.user)) void store.change((s) => ({ ...s, user }));
      })
      .catch(() => undefined);
    // Its name and version as they are now (an update changes the version).
    api
      .get<Partial<ServerInfo>>('/api/server/info')
      .then((info) => {
        if (alive) void store.change((s) => withServerInfo(s, info) ?? s);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // Once per sign-in (and app start), not after every change of the stored session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, stored?.token]);

  // The server stopped answering: try again by itself (now when the app comes back to the front,
  // then every few seconds), also at its other addresses (the relay away from home, its own address
  // back home), and carry on at the first that answers. Nobody has to tap "Try again" or restart.
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  // Back from the background: check the address in use at once (a few seconds at most), instead of
  // letting the screen wait for a request that hangs on a connection the phone closed meanwhile.
  const serverUrl = stored?.serverUrl;
  useEffect(() => {
    if (!active || !signedIn || !serverUrl) return;
    let stop = false;
    void findReachable([serverUrl], fetch).then((found) => {
      if (!stop && !found) setServerReachable(false);
    });
    return () => {
      stop = true;
    };
  }, [active, signedIn, serverUrl]);
  // The address in use answers, but a faster one may too: the app came home on the relay or the
  // public address. Checked when the app comes to the front and when the phone is online again;
  // the session carries on at the faster address. Nothing is shown while it looks.
  const addresses = stored?.addresses;
  useEffect(() => {
    if (!active || !signedIn || !serverUrl || !serverReachable || deviceOnline === false) return;
    const faster = fasterAddresses(serverUrl, addresses);
    if (!faster.length) return;
    let stop = false;
    void findReachable(faster, fetch, FASTER_TIMEOUT_MS).then((found) => {
      if (!stop && found) void store.change((s) => (s && s.serverUrl === serverUrl ? { ...s, serverUrl: found } : s));
    });
    return () => {
      stop = true;
    };
    // The list itself only changes together with the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, signedIn, serverUrl, serverReachable, deviceOnline, store]);
  useEffect(() => {
    if (!signedIn || !stored || serverReachable || !active || deviceOnline === false) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      const found = await findReachable(reconnectOrder(stored.serverUrl, stored.addresses), fetch);
      if (stop) return;
      if (found) {
        if (found !== stored.serverUrl) await store.change((s) => ({ ...s, serverUrl: found }));
        setServerReachable(true);
      } else timer = setTimeout(() => void attempt(), RECONNECT_EVERY_MS);
    };
    void attempt();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [signedIn, stored, serverReachable, active, deviceOnline, store]);

  // Where someone was in a film while the server was away: sent once it answers (see pendingProgress).
  const serverId = stored?.serverId;
  const viewerId = stored?.user?.id;
  useEffect(() => {
    spots.owner = signedIn ? spotOwner(serverId, viewerId) : null;
    if (!spots.owner || !serverReachable || deviceOnline === false) return;
    void flushSpots(api).then((n) => {
      if (n > 0) void queryClient.invalidateQueries({ queryKey: [serverUrl] });
    });
    // `api` follows the session, which these say enough about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, serverId, viewerId, serverReachable, deviceOnline]);

  const value: SessionValue = {
    ready,
    serverUrl: stored?.serverUrl ?? null,
    serverName: stored?.serverName ?? null,
    serverVersion: stored?.serverVersion ?? null,
    user: stored?.user ?? null,
    signedIn,
    cloudServerId: stored?.cloudServerId ?? null,
    sessionEnded,
    connection: connectionState(deviceOnline, serverReachable),
    api,
    deviceName: DEVICE_NAME,
    appVersion: APP_VERSION,
    t: translator(language),
    language,
    setServer: (url, info, cloudServerId = null, addresses = []) => save({ serverUrl: url, serverName: info.name, serverVersion: info.version, serverId: info.id ?? null, token: null, user: null, cloudServerId, addresses }),
    forgetServer: () => save(null),
    signIn: (token, user) => {
      setSessionEnded(false);
      // Nothing loaded for the previous account (or server) may show for this one: lists are kept
      // per server, and two accounts on the same server would otherwise share them.
      queryClient.clear();
      return store.change((s) => ({ ...s, token, user }));
    },
    updateUser: (user) => store.change((s) => ({ ...s, user })),
    switchProfile: async (id, pin) => {
      const r = await api.post<{ user: User; profile: NonNullable<User['profile']> }>('/api/profiles/select', pin ? { id, pin } : { id });
      const count = stored?.user?.profile?.count;
      // Everything loaded so far belongs to the other profile (progress, lists, Home).
      queryClient.clear();
      await store.change((s) => ({ ...s, user: { ...r.user, profile: { ...r.profile, count } } }));
    },
    signOut: async () => {
      try {
        await api.post('/api/auth/logout');
      } catch {
        /* the token simply expires on the server */
      }
      // Opened with the Vidalune account: back to its list of servers (not signed straight back in).
      await store.change((s) => (s.cloudServerId ? null : { ...s, token: null, user: null }));
    },
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
