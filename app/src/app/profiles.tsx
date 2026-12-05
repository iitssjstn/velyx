import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Button, ErrorState, Field, FocusPressable, Loading, styles } from '../components/ui';
import { Logo } from '../components/Logo';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { TV } from '../components/screen';
import { errorMessage } from '../lib/connection';
import { pinInput, profileGate } from '../lib/profiles';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import type { Profile, ProfileList } from '../lib/types';

/**
 * "Who's watching?": the profiles of this account. Asked once when the app starts and the account
 * has more than one profile, and from Account. A profile with a PIN asks for it first.
 */
export default function ProfilesScreen() {
  const { api, t, serverUrl, switchProfile } = useSession();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const list = useQuery({ queryKey: [serverUrl, 'profiles'], queryFn: () => api.get<ProfileList>('/api/profiles') });
  const [asking, setAsking] = useState<Profile | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const leave = () => {
    profileGate.done();
    if (from === 'account' && router.canGoBack()) router.back();
    else router.replace('/home');
  };
  const choose = async (p: Profile, code?: string) => {
    setBusy(true);
    setError(null);
    try {
      await switchProfile(p.id, code);
      leave();
    } catch (err) {
      setError(errorMessage(err, t));
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  const pick = (p: Profile) => {
    if (p.hasPin && p.id !== list.data?.current) {
      setAsking(p);
      setPin('');
      setError(null);
    } else void choose(p);
  };

  if (list.isLoading) return <Loading />;
  if (!list.data) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const size = TV ? 120 : 92;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: TV ? 32 : 24 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ headerShown: false }} />
      <Logo small />
      {asking ? (
        <View style={{ alignItems: 'center', gap: 16, width: '100%', maxWidth: 360 }}>
          <ProfileAvatar profile={asking} size={size} />
          <Text style={[styles.title, { textAlign: 'center' }]} accessibilityRole="header">{t('profiles.pinFor', { name: asking.name })}</Text>
          <Text style={[styles.muted, { textAlign: 'center' }]}>{t('profiles.pinHint')}</Text>
          <View style={{ width: 180 }}>
            <Field
              label={t('profiles.pin')}
              value={pin}
              autoFocus
              secureTextEntry
              keyboardType="number-pad"
              maxLength={4}
              onChangeText={(text) => {
                const v = pinInput(text);
                setPin(v);
                if (v.length === 4 && !busy) void choose(asking, v);
              }}
            />
          </View>
          {error && <Text style={{ color: colors.danger, textAlign: 'center' }} accessibilityRole="alert">{error}</Text>}
          <Button label={t('common.cancel')} variant="ghost" onPress={() => setAsking(null)} />
        </View>
      ) : (
        <>
          <Text style={[styles.title, { fontSize: TV ? 40 : 28, textAlign: 'center' }]} accessibilityRole="header">{t('profiles.whoIsWatching')}</Text>
          {error && <Text style={{ color: colors.danger }} accessibilityRole="alert">{error}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: TV ? 36 : 20, maxWidth: TV ? 900 : 420 }}>
            {list.data.profiles.map((p, i) => (
              <FocusPressable
                key={p.id}
                hasTVPreferredFocus={i === 0}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={[p.name, p.maxAge !== null ? t('profiles.kids', { age: p.maxAge }) : null, p.hasPin ? t('profiles.locked') : null].filter(Boolean).join(', ')}
                onPress={() => pick(p)}
                style={{ alignItems: 'center', width: size + 24 }}
              >
                {(focused) => (
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    <View style={{ padding: 4, borderRadius: size, borderWidth: 3, borderColor: focused ? colors.ink : 'transparent', transform: [{ scale: focused && TV ? 1.08 : 1 }] }}>
                      <ProfileAvatar profile={p} size={size} showLock />
                    </View>
                    <Text numberOfLines={1} style={{ color: p.id === list.data.current || focused ? colors.ink : colors.muted, fontSize: TV ? 18 : 15, fontWeight: p.id === list.data.current ? '700' : '500' }}>{p.name}</Text>
                    {p.maxAge !== null && <Text style={{ color: colors.muted, fontSize: 12, backgroundColor: colors.raised, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' }}>{t('profiles.kids', { age: p.maxAge })}</Text>}
                  </View>
                )}
              </FocusPressable>
            ))}
          </View>
          {list.data.canManage && (
            <Button
              label={t('profiles.manage')}
              variant="ghost"
              onPress={() => {
                profileGate.done();
                router.push('/account/profiles');
              }}
            />
          )}
        </>
      )}
    </ScrollView>
  );
}
