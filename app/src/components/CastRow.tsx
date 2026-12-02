import { FlatList, Text, View } from 'react-native';
import { router } from 'expo-router';
import { FocusPressable } from './ui';
import { personHref } from '../lib/person';
import { Artwork } from './media';
import { initials } from '../lib/tvDetail';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import type { Person } from '../lib/types';

/**
 * The cast of a movie or show on a phone or tablet, as on the TV: standing cards with photo, name and
 * role, in a row that scrolls to the right. Initials when there is no photo. A tap opens the person.
 */
export function CastRow({ cast, wide }: { cast: Person[]; wide: boolean }) {
  const { t } = useSession();
  if (!cast.length) return null;
  const card = wide ? 128 : 104;
  const side = wide ? 24 : 16;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700', paddingHorizontal: side }} accessibilityRole="header">
        {t('detail.cast')}
      </Text>
      <FlatList
        horizontal
        data={cast.slice(0, 30)}
        keyExtractor={(p, i) => `${p.id ?? p.name}-${i}`}
        contentContainerStyle={{ paddingHorizontal: side, gap: 12 }}
        showsHorizontalScrollIndicator={false}
        renderItem={({ item: p }) => (
          <FocusPressable
            accessibilityRole={personHref(p.tmdbId) ? 'button' : 'text'}
            accessibilityLabel={p.role ? `${p.name}, ${p.role}` : p.name}
            accessibilityHint={personHref(p.tmdbId) ? t('person.open', { name: p.name }) : undefined}
            onPress={personHref(p.tmdbId) ? () => router.push(personHref(p.tmdbId) as never) : undefined}
            style={({ pressed }) => ({ width: card, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.8 : 1 })}
          >
            <View style={{ width: '100%', height: Math.round(card * 1.3), backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' }}>
              {p.profilePath ? <Artwork path={p.profilePath} size="w185" style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: colors.muted, fontSize: 26, fontWeight: '700' }}>{initials(p.name)}</Text>}
            </View>
            <View style={{ paddingHorizontal: 8, paddingVertical: 7 }}>
              <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: '600' }}>{p.name}</Text>
              <Text numberOfLines={1} style={{ color: colors.faint, fontSize: 12 }}>{p.role || ' '}</Text>
            </View>
          </FocusPressable>
        )}
      />
    </View>
  );
}
