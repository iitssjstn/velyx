import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';
import { dialog } from '../lib/dialog';
import { readUpdateLater, rememberUpdateLater } from '../lib/remember';
import { installerUrl, showsUpdate, updateMessage, type UpdateInfo } from '../lib/update';
import { TV } from './screen';

/**
 * On Home, next to the cast button, for administrators: a newer Vidalune is out (as next to Account
 * on the website). Tapping it says how to update this server; *Later* hides it on this device until
 * an even newer version comes. Not on a TV (no Beheer there).
 */
export function UpdateBadge({ size = 24 }: { size?: number }) {
  const { api, t, serverUrl, user } = useSession();
  const admin = !TV && user?.role === 'admin';
  const q = useQuery({
    queryKey: [serverUrl, 'admin-update'],
    queryFn: () => api.get<UpdateInfo>('/api/admin/update'),
    enabled: admin,
    retry: false,
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });
  const [later, setLater] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void readUpdateLater().then(setLater);
  }, []);
  const info = q.data;
  if (!admin || later === undefined || !info || !showsUpdate(info, later)) return null;
  const open = () => {
    const installer = installerUrl(info);
    dialog.alert(t('update.title', { v: info.latest ?? '' }), updateMessage(info, t), [
      {
        text: t('update.later'),
        style: 'cancel',
        onPress: () => {
          if (!info.latest) return;
          setLater(info.latest);
          void rememberUpdateLater(info.latest);
        },
      },
      ...(installer ? [{ text: t('update.installer'), onPress: () => void Linking.openURL(installer) }] : []),
      ...(info.url ? [{ text: t('update.notes'), onPress: () => void Linking.openURL(info.url!) }] : []),
    ]);
  };
  return (
    <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('update.title', { v: info.latest ?? '' })} style={{ padding: 4 }}>
      <Feather name="arrow-up-circle" size={size} color={colors.accent} />
      <View style={{ position: 'absolute', top: 3, right: 3, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} />
    </Pressable>
  );
}
