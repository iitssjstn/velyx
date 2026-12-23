import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, askAgain, onUnauthorized } from './api';
import type { Profile, ServerInfo, User } from './types';
import { markProfileChosen } from './profiles';
import { currentLanguage, isLanguage, setLanguage } from '../i18n';
import { markSignedOut } from './vidalune';
import { syncSubtitlePrefs } from './prefs';
import { spotOwner } from './pendingProgress';
import { flushSpots, spots } from './progress';

/** Switches the interface to the signed-in user's language (their choice wins over the browser's). */
async function applyLanguage(user: Pick<User, 'language'>): Promise<void> {
  if (isLanguage(user.language) && user.language !== currentLanguage()) await setLanguage(user.language).catch(() => undefined);
}

interface AuthState {
  server: ServerInfo | undefined;
  user: User | null;
  loading: boolean;
  error: unknown;
  setUser: (user: User | null) => void;
  logout: () => Promise<void>;
  /** Watches as another profile of this account (its PIN when it has one); reloads everything. */
  switchProfile: (id: number, pin?: string) => Promise<void>;
  refetchServer: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const server = useQuery({ queryKey: ['server-info'], queryFn: () => api.get<ServerInfo>('/api/server/info'), staleTime: 60_000 });
  const me = useQuery({
    queryKey: ['me'],
    enabled: server.data !== undefined && !server.data.setupRequired,
    queryFn: async () => {
      try {
        const me = await api.get<{ user: User; profile?: User['profile'] }>('/api/auth/me');
        const user: User = { ...me.user, profile: me.profile ?? null };
        // Show the app in the user's own language from the first screen (loads it before rendering).
        await applyLanguage(user);
        return user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    // Only a server that is away for a moment: that is not the same as being signed out.
    retry: (count, err) => err instanceof ApiError && err.unreachable && askAgain(count, err),
  });

  const setUser = useCallback(
    (user: User | null) => {
      qc.setQueryData(['me'], user);
      if (user) void applyLanguage(user);
      if (!user) qc.removeQueries({ predicate: (q) => !['me', 'server-info'].includes(q.queryKey[0] as string) });
    },
    [qc],
  );

  const userId = me.data?.id;
  useEffect(() => {
    if (userId) return syncSubtitlePrefs();
  }, [userId]);

  // Progress that could not be sent before (the page was closed while the server was away).
  const serverId = server.data?.id;
  useEffect(() => {
    spots.owner = spotOwner(serverId, userId);
    void flushSpots().then((n) => {
      if (n > 0) void qc.invalidateQueries({ queryKey: ['home'] });
    });
  }, [serverId, userId, qc]);

  useEffect(() => {
    onUnauthorized(() => {
      if (qc.getQueryData(['me'])) setUser(null);
    });
    return () => onUnauthorized(null);
  }, [qc, setUser]);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      markSignedOut();
      setUser(null);
    }
  }, [setUser]);

  const switchProfile = useCallback(
    async (id: number, pin?: string) => {
      const r = await api.post<{ user: User; profile: Profile }>('/api/profiles/select', pin ? { id, pin } : { id });
      const count = qc.getQueryData<User | null>(['me'])?.profile?.count;
      // Everything shown so far belongs to the other profile (progress, lists, Home).
      qc.removeQueries({ predicate: (q) => !['me', 'server-info'].includes(q.queryKey[0] as string) });
      const user: User = { ...r.user, profile: { ...r.profile, count } };
      qc.setQueryData(['me'], user);
      void applyLanguage(user);
      markProfileChosen();
    },
    [qc],
  );

  const value = useMemo<AuthState>(
    () => ({
      server: server.data,
      user: me.data ?? null,
      loading: server.isLoading || (server.data !== undefined && !server.data.setupRequired && me.isLoading),
      error: server.error ?? me.error,
      setUser,
      logout,
      switchProfile,
      refetchServer: () => void server.refetch(),
    }),
    [server, me.data, me.isLoading, me.error, setUser, logout, switchProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function displayName(user: Pick<User, 'displayName' | 'username'> | null | undefined): string {
  return user?.displayName?.trim() || user?.username || '';
}

/** Like useAuth, but returns null outside the provider (used by error screens). */
export function useOptionalAuth(): AuthState | null {
  return useContext(AuthContext);
}
