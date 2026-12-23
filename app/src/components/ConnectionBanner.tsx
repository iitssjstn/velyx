import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { FocusPressable } from './ui';
import { usePathname } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';

const SHOW_AFTER_MS = 2000;

/**
 * A bar at the top while the device is offline or the server does not answer. What was loaded
 * stays usable underneath. The app looks for the server again by itself (see the session) and the
 * open screen loads again as soon as it answers; "Try again" does that at once. Not shown in the
 * player, which handles this itself.
 */
export function ConnectionBanner() {
  const { connection, signedIn, t, api } = useSession();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  // The server answers again (found by itself): load the open screen again.
  const before = useRef(connection);
  useEffect(() => {
    if (before.current !== 'ok' && connection === 'ok') void qc.refetchQueries({ type: 'active' });
    before.current = connection;
  }, [connection, qc]);
  // A gap of a moment (an update of vidalune.com) is over before it is worth a bar.
  const [lasts, setLasts] = useState(false);
  useEffect(() => {
    setLasts(false);
    if (connection === 'ok') return;
    const timer = setTimeout(() => setLasts(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connection]);
  if (connection === 'ok' || !lasts || !signedIn || pathname.startsWith('/play')) return null;
  const offline = connection === 'offline';
  return (
    <View
      accessibilityRole="alert"
      style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.raised, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: 12 }}
    >
      <Feather name={offline ? 'wifi-off' : 'cloud-off'} size={20} color={colors.danger} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.ink, fontWeight: '600' }}>{t(offline ? 'connection.offline' : 'connection.unreachable')}</Text>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{t(offline ? 'connection.offlineHint' : 'connection.unreachableHint')}</Text>
      </View>
      {!offline && (
        <FocusPressable
          accessibilityRole="button"
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            try {
              // The open screen's data, and a small request that tells whether the server answers again.
              await Promise.allSettled([qc.refetchQueries({ type: 'active' }), api.get('/api/server/info')]);
            } finally {
              setBusy(false);
            }
          }}
          hitSlop={8}
          style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.button, opacity: pressed ? 0.8 : 1 })}
        >
          {busy ? <ActivityIndicator size="small" color={colors.buttonInk} /> : <Text style={{ color: colors.buttonInk, fontWeight: '600' }}>{t('connection.retry')}</Text>}
        </FocusPressable>
      )}
    </View>
  );
}
