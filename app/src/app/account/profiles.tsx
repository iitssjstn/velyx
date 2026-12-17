import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Chips } from '../../components/Admin';
import { ProfileAvatar } from '../../components/ProfileAvatar';
import { Button, ErrorState, Field, FocusPressable, Loading, styles } from '../../components/ui';
import { TV } from '../../components/screen';
import { errorMessage } from '../../lib/connection';
import { dialog } from '../../lib/dialog';
import { needPinNames, pinInput, profileBody, profileColor, profileFacts, validPin } from '../../lib/profiles';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';
import type { Profile, ProfileList } from '../../lib/types';

/** Account → Profiles: who watches on this account; added and changed from the main profile. */
export default function ProfilesSettings() {
  const { api, t, serverUrl } = useSession();
  const list = useQuery({ queryKey: [serverUrl, 'profiles'], queryFn: () => api.get<ProfileList>('/api/profiles') });
  const [editing, setEditing] = useState<Profile | 'new' | null>(null);
  if (list.isLoading) return <Loading />;
  if (!list.data) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const data = list.data;
  const main = data.profiles.find((p) => p.main);
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t('profiles.title') }} />
      <ScrollView style={styles.screen} contentContainerStyle={{ padding: TV ? 48 : 16, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {editing ? (
          <ProfileForm profile={editing === 'new' ? null : editing} colors={data.colors} ages={data.ages} onDone={() => setEditing(null)} />
        ) : (
          <>
            <Text style={styles.muted}>{t('profiles.intro', { max: data.max })}</Text>
            {needPinNames(data).length > 0 && <Text accessibilityRole="alert" style={{ color: colors.ink, backgroundColor: colors.raised, borderColor: colors.danger, borderWidth: 1, padding: 12, borderRadius: radius.md }}>{t('profiles.needPin', { names: needPinNames(data).join(', ') })}</Text>}
            {!data.canManage && <Text style={[styles.muted, { backgroundColor: colors.raised, padding: 12, borderRadius: radius.md }]}>{t('profiles.onlyMain', { name: main?.name ?? '' })}</Text>}
            {data.profiles.map((p) => (
              <FocusPressable
                key={p.id}
                accessibilityRole={data.canManage ? 'button' : 'text'}
                accessibilityLabel={data.canManage ? t('profiles.edit', { name: p.name }) : p.name}
                onPress={data.canManage ? () => setEditing(p) : undefined}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: TV ? 10 : 0, borderRadius: radius.sm }}
              >
                <ProfileAvatar profile={p} size={44} showLock />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>{p.name}</Text>
                  <Text style={styles.muted}>{profileFacts(p, t)}</Text>
                </View>
                {data.canManage && <Feather name="edit-2" size={18} color={colors.muted} />}
              </FocusPressable>
            ))}
            {data.canManage && (data.profiles.length >= data.max ? <Text style={styles.muted}>{t('profiles.full', { max: data.max })}</Text> : <Button label={t('profiles.add')} variant="ghost" onPress={() => setEditing('new')} />)}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ProfileForm({ profile, colors: choices, ages, onDone }: { profile: Profile | null; colors: string[]; ages: number[]; onDone: () => void }) {
  const { api, t, serverUrl, user, updateUser } = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState(profile?.name ?? '');
  const [color, setColor] = useState(profile?.color ?? choices[0] ?? 'violet');
  const [maxAge, setMaxAge] = useState<number | null>(profile?.maxAge ?? null);
  const [pin, setPin] = useState('');
  const [removePin, setRemovePin] = useState(false);
  const [busy, setBusy] = useState(false);
  const main = Boolean(profile?.main);
  const pinOk = pin === '' || validPin(pin);

  const after = async (changed: Profile | null, countBy: number) => {
    await qc.invalidateQueries({ queryKey: [serverUrl, 'profiles'] });
    if (user?.profile) {
      const mine = changed && changed.id === user.profile.id ? { ...changed, count: user.profile.count } : user.profile;
      await updateUser({ ...user, ...(changed && changed.id === user.profile.id ? { displayName: changed.name } : {}), profile: { ...mine, count: Math.max(1, (user.profile.count ?? 1) + countBy) } });
    }
    onDone();
  };
  const save = async () => {
    if (!name.trim() || !pinOk) return;
    setBusy(true);
    try {
      const body = profileBody({ name, color, maxAge, pin, removePin }, main);
      const saved = profile ? await api.patch<Profile>(`/api/profiles/${profile.id}`, body) : await api.post<Profile>('/api/profiles', body);
      await after(saved, profile ? 0 : 1);
    } catch (err) {
      dialog.alert(t('common.error'), errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    dialog.alert(t('profiles.remove'), t('profiles.removeConfirm', { name: profile!.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('profiles.remove'),
        style: 'destructive',
        onPress: () =>
          void api
            .del(`/api/profiles/${profile!.id}`)
            .then(() => after(null, -1))
            .catch((err) => dialog.alert(t('common.error'), errorMessage(err, t))),
      },
    ]);

  return (
    <View style={{ gap: 18 }}>
      <Text style={styles.title} accessibilityRole="header">{profile ? t('profiles.edit', { name: profile.name }) : t('profiles.add')}</Text>
      <Field label={t('profiles.name')} value={name} onChangeText={setName} maxLength={30} autoFocus={!TV} />
      <View style={{ gap: 8 }}>
        <Text style={styles.label}>{t('profiles.color')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {choices.map((c) => (
            <FocusPressable key={c} accessibilityRole="radio" accessibilityState={{ selected: color === c }} accessibilityLabel={c} onPress={() => setColor(c)} style={{ padding: 3, borderRadius: 40, borderWidth: 2, borderColor: color === c ? colors.ink : 'transparent' }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: profileColor(c) }} />
            </FocusPressable>
          ))}
        </View>
      </View>
      {!main && (
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>{t('profiles.ageLimit')}</Text>
          <Chips value={maxAge === null ? '' : String(maxAge)} choices={[{ value: '', label: t('profiles.ageNone') }, ...ages.map((a) => ({ value: String(a), label: t('profiles.ageUpTo', { age: a }) }))]} onChange={(v) => setMaxAge(v === '' ? null : Number(v))} />
          <Text style={styles.muted}>{t('profiles.ageHint')}</Text>
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Field label={t('profiles.pin')} value={pin} secureTextEntry keyboardType="number-pad" maxLength={4} onChangeText={(v) => setPin(pinInput(v))} />
        <Text style={styles.muted}>{profile?.hasPin && !removePin ? t('profiles.pinSet') : t('profiles.pinNone')}</Text>
        {!pinOk && <Text style={{ color: colors.danger }}>{t('profiles.pinInvalid')}</Text>}
        {profile?.hasPin && !removePin && <Button label={t('profiles.pinRemove')} variant="ghost" onPress={() => { setRemovePin(true); setPin(''); }} />}
      </View>
      <Button label={t('profiles.save')} busy={busy} disabled={!name.trim() || !pinOk} onPress={() => void save()} />
      <Button label={t('common.cancel')} variant="ghost" onPress={onDone} />
      {profile && !main && <Button label={t('profiles.remove')} variant="ghost" onPress={remove} />}
    </View>
  );
}
