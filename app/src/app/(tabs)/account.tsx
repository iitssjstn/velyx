import { useEffect, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { PlaybackSettings } from '../../components/Settings';
import { Button, Field, FocusPressable, styles } from '../../components/ui';
import type { Language } from '../../lib/i18n';
import { TV } from '../../components/screen';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';
import type { User } from '../../lib/types';
import { dialog } from '../../lib/dialog';
import { showsAdminTab } from '../../lib/admin';
import { useNotices } from '../../components/useNotices';

export default function Account() {
  const { t, api, user, serverName, serverVersion, appVersion, deviceName, signOut, forgetServer, updateUser, serverUrl } = useSession();
  const qc = useQueryClient();
  const seerr = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const notices = useNotices();
  const [busy, setBusy] = useState(false);

  const leave = async (thenForget: boolean) => {
    setBusy(true);
    try {
      // Signed out on purpose: the tabs then go to the list of servers, which opens none by itself
      // (signedOutRoute). Not navigated from here too: two lists, one of them opening the server again.
      await signOut();
      if (thenForget) await forgetServer();
      qc.clear();
    } finally {
      setBusy(false);
    }
  };
  const confirm = (message: string, action: () => void) =>
    dialog.alert('Vidalune', message, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.ok'), style: 'destructive', onPress: action },
    ]);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      {user && <Profile user={user} onSaved={updateUser} />}

      {/* Administrators (phone and tablet): the server's admin, here instead of its own tab. */}
      {showsAdminTab(user, TV) && (
        <Section title={t('tabs.admin')}>
          <Row icon="sliders" label={t('account.admin')} href="/admin" />
        </Section>
      )}

      <Section title={t('account.language')}>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
          {(['en', 'nl'] as const).map((lang) => (
            <LanguageChoice
              key={lang}
              lang={lang}
              selected={user?.language === lang}
              onPress={async () => {
                try {
                  const r = await api.put<{ user: User }>('/api/account/language', { language: lang });
                  await updateUser(r.user);
                  void qc.invalidateQueries();
                } catch (err) {
                  dialog.alert(t('common.error'), (err as Error).message);
                }
              }}
            />
          ))}
        </View>
      </Section>

      <Section title={t('account.lists')}>
        {/* On a phone the watchlist and favorites have their own tab (My list) and Collections a button on Home. */}
        {TV && <Row icon="bookmark" label={t('lists.watchlist')} href="/list/watchlist" />}
        {TV && <Row icon="heart" label={t('lists.favorites')} href="/list/favorites" />}
        {TV && <Row icon="layers" label={t('account.collections')} href="/collections" />}
        {seerr.data?.enabled && <Row icon="inbox" label={t('account.requests')} href="/requests" />}
        {(notices.data?.items?.length ?? 0) > 0 && <Row icon="bell" label={notices.data!.unread > 0 ? t('notices.unread', { count: notices.data!.unread }) : t('notices.title')} href="/notices" />}
        <Row icon="clock" label={t('account.history')} href="/account/history" />
      </Section>

      <PlaybackSettings />

      <Section title={t('profiles.title')}>
        {user?.profile && <Text style={styles.muted}>{t('profiles.watching', { name: user.profile.name })}</Text>}
        {(user?.profile?.count ?? 1) > 1 && <Row icon="users" label={t('profiles.switch')} href="/profiles?from=account" />}
        <Row icon="user-plus" label={t('profiles.manage')} href="/account/profiles" />
      </Section>

      <Section title={t('account.security')}>
        <Row icon="key" label={t('account.password')} href="/account/password" />
        <Row icon="smartphone" label={t('account.sessions')} href="/account/sessions" />
      </Section>

      <Section title={t('account.aboutApp')}>
        <Text style={styles.muted}>
          {t('account.server')}: {serverName}
        </Text>
        {serverVersion ? <Text style={styles.muted}>{t('account.version', { version: serverVersion })}</Text> : null}
        <Text style={styles.muted}>{t('account.appVersion', { version: appVersion })}</Text>
        <Text style={styles.muted}>{t('account.device', { name: deviceName })}</Text>
        <Text style={styles.muted}>{t('account.tmdbCredit')}</Text>
      </Section>

      <Button label={t('account.signOut')} variant="ghost" busy={busy} onPress={() => confirm(t('account.signOutConfirm'), () => void leave(false))} />
      <Text style={styles.muted}>{t('account.signOutHint')}</Text>
      <Button label={t('account.switchServer')} variant="ghost" disabled={busy} onPress={() => confirm(t('account.switchServerConfirm'), () => void leave(true))} />
    </ScrollView>
  );
}

function Profile({ user, onSaved }: { user: User; onSaved: (u: User) => Promise<void> }) {
  const { t, api } = useSession();
  const [name, setName] = useState(user.displayName ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setName(user.displayName ?? ''), [user.displayName]);
  const changed = name.trim() !== (user.displayName ?? '');
  return (
    <Section title={t('account.profile')}>
      <Text style={styles.muted}>{t('account.username', { name: user.username })}</Text>
      <Field label={t('account.displayName')} value={name} onChangeText={(v) => (setName(v), setState('idle'))} maxLength={64} returnKeyType="done" />
      {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Button
          label={t('account.save')}
          busy={state === 'busy'}
          disabled={!changed}
          onPress={async () => {
            setState('busy');
            setError(null);
            try {
              const r = await api.put<{ user: User }>('/api/account/profile', { displayName: name.trim() || null });
              await onSaved(r.user);
              setState('saved');
            } catch (err) {
              setError((err as Error).message || t('common.error'));
              setState('idle');
            }
          }}
        />
        {state === 'saved' && <Text style={[styles.muted, { color: colors.ok }]}>{t('account.saved')}</Text>}
      </View>
    </Section>
  );
}

function LanguageChoice({ lang, selected, onPress }: { lang: Language; selected: boolean; onPress: () => void }) {
  return (
    <FocusPressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={selected ? undefined : onPress}
      style={{ flex: 1, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? colors.button : colors.raised }}
    >
      <Text style={{ color: selected ? colors.buttonInk : colors.ink, fontWeight: '600' }}>{lang === 'nl' ? 'Nederlands' : 'English'}</Text>
    </FocusPressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 10 }}>
      <Text style={[styles.label, { fontWeight: '600' }]} accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

function Row({ icon, label, href }: { icon: React.ComponentProps<typeof Feather>['name']; label: string; href: Href }) {
  return (
    <FocusPressable accessibilityRole="button" onPress={() => router.push(href)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, opacity: pressed ? 0.7 : 1, ...(Platform.isTV && { paddingHorizontal: 10, borderRadius: radius.sm }) })}>
      <Feather name={icon} size={18} color={colors.muted} />
      <Text style={[styles.body, { flex: 1 }]}>{label}</Text>
      <Feather name="chevron-right" size={18} color={colors.faint} />
    </FocusPressable>
  );
}
