import { Feather } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { FlatList, Linking, RefreshControl, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Artwork, useWide } from '../../components/media';
import { DetailSkeleton } from '../../components/Skeleton';
import { TV } from '../../components/screen';
import { Focusable, SIDE } from '../../components/TvHome';
import { ErrorState, FocusPressable, FocusRing, Lift } from '../../components/ui';
import { initials } from '../../lib/tvDetail';
import { rowScroll } from '../../lib/tvHome';
import { knownFor, personFacts, personTitleHref, socialLinks, type PersonDetails, type PersonTitle } from '../../lib/person';
import { useSession } from '../../lib/session';
import { colors, radius } from '../../lib/theme';

/**
 * A person from a cast: photo, who they are, where they are from, their biography and what they
 * played in (on this server first). Social media only on a phone or tablet, not on the TV.
 */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, t, serverUrl, language } = useSession();
  const wide = useWide();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  // TV: Vidalune scrolls itself to the row with the focus (with its heading), in the middle of the
  // screen, and again once the layout settles (the biography folds back up when it loses the focus).
  const scroll = useRef<ScrollView>(null);
  const rows = useRef(new Map<string, { y: number; h: number }>());
  const active = useRef<string | null>(null);
  const place = (key: string) => {
    if (!TV) return;
    if (key === 'top') return scroll.current?.scrollTo({ y: 0, animated: true });
    const r = rows.current.get(key);
    if (r) scroll.current?.scrollTo({ y: rowScroll(r.y, r.h, height), animated: true });
  };
  const rowProps = (key: string) => ({
    onLayout: (y: number, h: number) => {
      rows.current.set(key, { y, h });
      if (active.current === key) place(key);
    },
    onCardFocus: () => {
      active.current = key;
      place(key);
    },
  });
  const q = useQuery({ queryKey: [serverUrl, 'person', id], queryFn: () => api.get<PersonDetails>(`/api/people/${id}`), staleTime: 10 * 60_000 });
  const seerr = useQuery({ queryKey: [serverUrl, 'seerr'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const canRequest = Boolean(seerr.data?.enabled);
  if (q.isLoading) return <DetailSkeleton wide={wide} />;
  if (!q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const date = (d: string) => {
    const at = new Date(`${d}T12:00:00Z`);
    return Number.isNaN(at.getTime()) ? d : at.toLocaleDateString(language === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  };
  const facts = personFacts(p, t, date);
  const dept = knownFor(p.knownFor, t);
  if (dept) facts.unshift({ label: t('person.knownFor'), value: dept });
  const socials = TV ? [] : socialLinks(p.socials);
  const side = TV ? SIDE : wide ? 24 : 16;
  const photoWidth = TV ? 220 : wide ? 200 : Math.min(150, Math.round(width * 0.38));
  const bio = p.biography ?? '';
  const long = bio.length > 400;

  const header = (
    <View style={{ flexDirection: 'row', gap: TV ? 40 : 18, paddingHorizontal: side, alignItems: 'flex-start' }}>
      <View style={{ width: photoWidth, height: Math.round(photoWidth * 1.5), borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' }}>
        {p.profilePath ? <Artwork path={p.profilePath} size="w342" label={p.name} style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: colors.muted, fontSize: 40, fontWeight: '700' }}>{initials(p.name)}</Text>}
      </View>
      <View style={{ flex: 1, gap: 10 }}>
        <Text style={{ color: colors.ink, fontSize: TV ? 40 : 24, fontWeight: '700' }} accessibilityRole="header">
          {p.name}
        </Text>
        {facts.map((f) => (
          <Text key={f.label} style={{ color: colors.muted, fontSize: TV ? 18 : 14, lineHeight: TV ? 26 : 20 }}>
            {f.label}: <Text style={{ color: colors.ink }}>{f.value}</Text>
          </Text>
        ))}
        {socials.length > 0 && (
          <View accessibilityLabel={t('person.socials')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            {socials.map((s) => (
              <FocusPressable key={s.key} accessibilityRole="link" onPress={() => void Linking.openURL(s.url)} style={{ borderWidth: 1, borderColor: colors.outline, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
                <Text style={{ color: colors.ink, fontSize: 13 }}>{s.name} <Feather name="external-link" size={12} color={colors.muted} /></Text>
              </FocusPressable>
            ))}
          </View>
        )}
        {TV && bio ? (
          // On the TV the story sits next to the photo; it can take the focus so the page can be scrolled.
          <Focusable
            accessibilityRole="text"
            onFocus={() => {
              active.current = 'top';
              place('top');
            }}
          >
            {(focused) => (
              <View style={{ marginTop: 6, padding: 14, borderRadius: radius.lg, borderWidth: 2, borderColor: focused ? colors.ink : 'transparent', backgroundColor: colors.surface, maxWidth: 1100 }}>
                <Text numberOfLines={focused ? undefined : 7} style={{ color: 'rgba(236,232,244,0.9)', fontSize: 16, lineHeight: 24 }}>{bio}</Text>
              </View>
            )}
          </Focusable>
        ) : null}
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: p.name, headerShown: !TV }} />
      <ScrollView
        ref={scroll}
        scrollsChildToFocus={TV ? false : undefined}
        contentContainerStyle={{ paddingTop: TV ? 48 : 16, paddingBottom: 48, gap: 24 }}
        refreshControl={TV ? undefined : <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.accent} colors={[colors.accent]} />}
      >
        {header}
        {!TV && (
          <View style={{ paddingHorizontal: side, gap: 6 }}>
            <Text style={{ color: colors.ink, fontSize: 18, fontWeight: '700' }} accessibilityRole="header">{t('person.biography')}</Text>
            {bio ? (
              <>
                <Text numberOfLines={long && !open ? 6 : undefined} style={{ color: colors.muted, fontSize: 14, lineHeight: 21 }}>{bio}</Text>
                {long && (
                  <FocusPressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
                    <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '600' }}>{open ? t('person.less') : t('person.more')}</Text>
                  </FocusPressable>
                )}
              </>
            ) : (
              <Text style={{ color: colors.faint, fontSize: 14 }}>{t('person.noBiography')}</Text>
            )}
          </View>
        )}
        {!p.complete && <Text style={{ color: colors.muted, fontSize: 13, paddingHorizontal: side }}>{t('person.incomplete')}</Text>}
        <TitleRow title={t('person.inLibrary')} titles={p.library} canRequest={canRequest} side={side} {...rowProps('library')} />
        <TitleRow title={t('person.other')} hint={canRequest ? t('person.otherHint') : t('person.otherNoRequests')} titles={p.other} canRequest={canRequest} side={side} {...rowProps('other')} />
      </ScrollView>
    </>
  );
}

function TitleRow({ title, hint, titles, canRequest, side, onLayout, onCardFocus }: { title: string; hint?: string; titles: PersonTitle[]; canRequest: boolean; side: number; onLayout: (y: number, h: number) => void; onCardFocus: () => void }) {
  if (!titles.length) return null;
  const card = TV ? 150 : 110;
  return (
    <View style={{ gap: 4 }} onLayout={(e) => onLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
      <Text style={{ color: colors.ink, fontSize: TV ? 20 : 18, fontWeight: '700', paddingHorizontal: side }} accessibilityRole="header">{title}</Text>
      {hint ? <Text style={{ color: colors.muted, fontSize: TV ? 15 : 13, paddingHorizontal: side }}>{hint}</Text> : null}
      <FlatList
        horizontal
        data={titles}
        keyExtractor={(x) => `${x.type}-${x.tmdbId}-${x.id ?? ''}`}
        contentContainerStyle={{ paddingHorizontal: side, paddingTop: TV ? 16 : 8, paddingBottom: TV ? 30 : 4, gap: TV ? 20 : 12 }}
        showsHorizontalScrollIndicator={false}
        renderItem={({ item }) => {
          const href = personTitleHref(item, canRequest);
          const label = [item.title, item.year, item.role].filter(Boolean).join(', ');
          return (
            <FocusPressable accessibilityRole={href ? 'button' : 'text'} accessibilityLabel={label} focusable={TV ? true : undefined} onFocus={onCardFocus} onPress={href ? () => router.push(href as never) : undefined} style={{ width: card }}>
              {(focused) => (
                <>
                  <Lift focused={focused}>
                    <Artwork path={item.posterPath} size="w342" label={item.title} style={{ width: card, height: Math.round(card * 1.5), borderRadius: radius.md }} />
                    <FocusRing focused={focused} />
                  </Lift>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: TV ? 15 : 13, fontWeight: '600', marginTop: 6 }}>{item.title}</Text>
                  <Text numberOfLines={1} style={{ color: colors.faint, fontSize: TV ? 13 : 12 }}>{[item.year, item.role].filter(Boolean).join(' · ') || ' '}</Text>
                </>
              )}
            </FocusPressable>
          );
        }}
      />
    </View>
  );
}
