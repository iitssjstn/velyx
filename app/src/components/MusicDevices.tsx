import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { RemoteDevice, RemoteKind } from '../lib/musicRemote';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import { RoundButton } from './Music';
import { useMusicDevices } from './MusicPlayer';
import { TV } from './screen';
import { FocusPressable } from './ui';

const ICONS: Record<RemoteKind, React.ComponentProps<typeof Feather>['name']> = { web: 'monitor', phone: 'smartphone', tablet: 'tablet', tv: 'tv' };

/** "Playing on Living room TV", while the music shown here plays on another device. */
export function PlayingOn({ center }: { center?: boolean }) {
  const { t } = useSession();
  const { remote, cast } = useMusicDevices();
  const name = cast.on ? cast.device : remote?.name;
  if (!name) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: center ? 'center' : 'flex-start' }}>
      <Feather name={cast.on ? 'cast' : ICONS[remote!.kind]} size={13} color={colors.accent} />
      <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
        {t('music.remote.playingOn', { name })}
      </Text>
    </View>
  );
}

/** The button with the devices this profile can play on: this one and the others that are open. */
export function DevicesButton({ open: shown, onOpenChange, focused }: { open?: boolean; onOpenChange?: (open: boolean) => void; focused?: boolean } = {}) {
  const { t } = useSession();
  const { devices, remote, pickDevice, cast, toggleCast } = useMusicDevices();
  // On a TV the remote opens it (the music player's row of buttons); elsewhere it opens itself.
  const [ownOpen, setOwnOpen] = useState(false);
  const open = shown ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  // A Chromecast from the phone or tablet (a TV is the player itself).
  const canCast = !TV;
  if (!devices.length && !canCast) return null;
  const self = devices.find((d) => d.self);
  const others = devices.filter((d) => !d.self);
  const activeId = cast.on ? null : (remote?.id ?? self?.id);
  const pick = (device: RemoteDevice) => {
    setOpen(false);
    pickDevice(device);
  };
  return (
    <>
      <RoundButton icon="speaker" label={t('music.remote.devices')} active={!!remote || cast.on} focused={focused} onPress={() => setOpen(true)} />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
          <Pressable style={{ backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: 16, paddingBottom: 32, gap: 4 }}>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 6 }}>{t('music.remote.devices')}</Text>
            {[...(self ? [self] : []), ...others].map((device) => {
              const active = device.id === activeId;
              const now = device.state?.track;
              return (
                <FocusPressable
                  key={device.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => pick(device)}
                  hasTVPreferredFocus={active}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, borderRadius: radius.md, backgroundColor: pressed ? colors.raised : 'transparent' })}
                >
                  <Feather name={ICONS[device.kind]} size={22} color={active ? colors.accent : colors.ink} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: active ? colors.accent : colors.ink, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
                      {device.self ? t('music.remote.thisDevice') : device.name}
                    </Text>
                    {!device.self ? (
                      <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>
                        {now ? `${now.title} · ${now.artist}` : t('music.remote.idle')}
                      </Text>
                    ) : null}
                  </View>
                  {active ? <Feather name="check" size={18} color={colors.accent} /> : null}
                </FocusPressable>
              );
            })}
            {canCast ? (
              <FocusPressable
                accessibilityRole="button"
                accessibilityState={{ selected: cast.on }}
                onPress={() => {
                  setOpen(false);
                  toggleCast();
                }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, borderRadius: radius.md, backgroundColor: pressed ? colors.raised : 'transparent' })}
              >
                <Feather name="cast" size={22} color={cast.on ? colors.accent : colors.ink} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: cast.on ? colors.accent : colors.ink, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>{cast.on ? cast.device : t('music.remote.chromecast')}</Text>
                  {cast.on ? <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={1}>{t('music.remote.castStop')}</Text> : null}
                </View>
                {cast.on ? <Feather name="check" size={18} color={colors.accent} /> : null}
              </FocusPressable>
            ) : null}
            {!others.length ? <Text style={{ color: colors.muted, fontSize: 13, padding: 10 }}>{t('music.remote.noOthers')}</Text> : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
