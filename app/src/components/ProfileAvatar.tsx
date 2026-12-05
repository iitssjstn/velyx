import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { colors } from '../lib/theme';
import { profileColor, profileInitial } from '../lib/profiles';
import { useSession } from '../lib/session';
import type { Profile } from '../lib/types';

/** A profile's round picture: its photo, or its first letter on its colour; a lock when it has a PIN. */
export function ProfileAvatar({ profile, size = 40, showLock = false }: { profile: Pick<Profile, 'name' | 'color' | 'avatarUrl' | 'hasPin'>; size?: number; showLock?: boolean }) {
  const { api } = useSession();
  return (
    <View style={{ width: size, height: size }}>
      {profile.avatarUrl ? (
        <Image source={{ uri: api.url(profile.avatarUrl), headers: api.headers() }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" />
      ) : (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: profileColor(profile.color), alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.bg, fontSize: size * 0.42, fontWeight: '700' }}>{profileInitial(profile.name)}</Text>
        </View>
      )}
      {showLock && profile.hasPin && (
        <View style={{ position: 'absolute', right: -2, bottom: -2, width: size * 0.34, height: size * 0.34, borderRadius: size, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="lock" size={size * 0.17} color={colors.muted} />
        </View>
      )}
    </View>
  );
}
