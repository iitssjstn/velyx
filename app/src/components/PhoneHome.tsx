import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, LayoutAnimation, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Artwork, useWide } from './media';
import { Shade } from './TvHome';
import { FocusPressable, Lift, OUTLINE_INK, buttonLook, styles } from './ui';
import { useServerAction } from './actions';
import { useMusic } from './MusicPlayer';
import { genreHref, homeChips, phoneHero, timeLeft } from '../lib/phoneHome';
import { savedRequest } from '../lib/lists';
import { continueLine } from '../lib/continue';
import { resumeHref } from '../lib/resume';
import { GLOW } from '../lib/palette';
import { useSession } from '../lib/session';
import { colors, radius } from '../lib/theme';
import type { ContinueItem, HomeData } from '../lib/types';
import { continuePreview, rememberFor } from '../lib/preview';

/** The buttons under the logo: Series, Movies, Genres and Collections (they replaced those tabs on a phone). */
export function HomeChips() {
  const { api, t, serverUrl } = useSession();
  // The music player shows on the music screens only; here the Music button says that something plays.
  const { current: musicTrack, playing: musicPlaying } = useMusic();
  // Music shows once the server has some that this viewer can hear (not for a kids profile).
  const music = useQuery({ queryKey: [serverUrl, 'music'], queryFn: () => api.get<{ enabled: boolean; albums: number }>('/api/music'), staleTime: 5 * 60_000 });
  const [genresOpen, setGenresOpen] = useState(false);
  const toggleGenres = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setGenresOpen((open) => !open);
  };
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 14 }}>
        {homeChips(!!music.data?.enabled && music.data.albums > 0).map((c) => {
          const menu = c.key === 'genres';
          return (
            <FocusPressable
              key={c.key}
              accessibilityRole={menu ? 'button' : 'link'}
              accessibilityState={menu ? { expanded: genresOpen } : undefined}
              onPress={() => (menu ? toggleGenres() : router.push(c.href as Href))}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: menu && genresOpen ? colors.accent : colors.outline, borderRadius: radius.pill, paddingHorizontal: 15, paddingVertical: 7, opacity: pressed ? 0.7 : 1 })}
            >
              {c.key === 'music' && musicTrack && musicPlaying && <Feather name="volume-2" size={14} color={colors.accent} accessibilityLabel={t('music.nowPlaying')} />}
              <Text style={{ color: colors.ink, fontSize: 14 }}>{t(c.label)}</Text>
              {menu && <Feather name={genresOpen ? 'chevron-up' : 'chevron-down'} size={14} color={colors.ink} />}
            </FocusPressable>
          );
        })}
      </ScrollView>
      {genresOpen && <GenresMenu onClose={() => setGenresOpen(false)} />}
    </View>
  );
}

type Genre = { id: number; name: string; count: number };

/** The Genres menu under the buttons, like the one on the website: the library's genres, films or series. */
function GenresMenu({ onClose }: { onClose: () => void }) {
  const { api, t, serverUrl } = useSession();
  const [kind, setKind] = useState<'movies' | 'shows'>('movies');
  const genres = useQuery({
    queryKey: [serverUrl, 'genres', kind],
    queryFn: () => api.get<Genre[]>(`/api/genres?type=${kind}`),
    staleTime: 5 * 60_000,
  });
  const open = (href: string) => {
    onClose();
    router.push(href as Href);
  };
  const tab = (value: 'movies' | 'shows', label: string) => (
    <FocusPressable key={value} accessibilityRole="button" accessibilityState={{ selected: kind === value }} onPress={() => setKind(value)} style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: kind === value ? colors.button : colors.raised }}>
      <Text style={{ color: kind === value ? colors.buttonInk : colors.ink, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </FocusPressable>
  );
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 16, padding: 12, gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.outline, backgroundColor: colors.surface }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {tab('movies', t('genres.movies'))}
        {tab('shows', t('genres.shows'))}
      </View>
      {genres.isLoading ? (
        <ActivityIndicator color={colors.accent} style={{ paddingVertical: 12 }} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(genres.data ?? []).map((g) => (
            <FocusPressable key={g.id} accessibilityRole="link" onPress={() => open(genreHref(kind, g.id))} style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.raised, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: colors.ink, fontSize: 13 }}>{g.name}</Text>
            </FocusPressable>
          ))}
        </View>
      )}
      <FocusPressable accessibilityRole="link" onPress={() => open('/genres')} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
        <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('genres.all')} <Feather name="chevron-right" size={14} color={colors.accent} /></Text>
      </FocusPressable>
    </View>
  );
}

/** The big card at the top: where you left off, else the newest title, with Play and the watchlist. */
export function PhoneHeroCard({ data }: { data: HomeData }) {
  const { t } = useSession();
  const send = useServerAction();
  const wide = useWide();
  const { width } = useWindowDimensions();
  const hero = phoneHero(data, t);
  const [saved, setSaved] = useState(hero?.saved?.active ?? false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSaved(hero?.saved?.active ?? false), [hero?.saved?.active]);
  if (!hero) return null;
  // A standing card on a phone; on a tablet or in landscape not wider than a phone's.
  const cardWidth = Math.min(width - 32, wide ? 420 : 520);
  const toggle = async () => {
    if (!hero.saved || busy) return;
    const next = !saved;
    setSaved(next);
    setBusy(true);
    if (!(await send(savedRequest('watchlist', hero.saved.kind, hero.saved.id, next)))) setSaved(!next);
    setBusy(false);
  };
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 16, marginBottom: 28 }}>
      <FocusPressable
        accessibilityRole="button"
        accessibilityLabel={`${hero.title}, ${t('home.details')}`}
        onPress={() => router.push(hero.details as Href)}
        style={{ width: cardWidth, aspectRatio: 4 / 5, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', boxShadow: GLOW.focus }}
      >
        <Artwork path={hero.art} size="w780" label={hero.title} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
        <Shade side="bottom" height="62%" />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 18, alignItems: 'center' }}>
          <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1.8, textTransform: 'uppercase' }}>{hero.kicker}</Text>
          <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 34, lineHeight: 38, fontWeight: '800', textAlign: 'center', marginTop: 6, letterSpacing: -0.5 }}>{hero.title}</Text>
          {hero.facts ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, marginTop: 6 }}>{hero.facts}</Text> : null}
          {hero.percent > 0 && (
            <View style={{ height: 3, width: 160, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 10, overflow: 'hidden' }}>
              <View style={{ height: 3, width: `${Math.round(hero.percent)}%`, backgroundColor: colors.accent }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, alignSelf: 'stretch' }}>
            <FocusPressable accessibilityRole="button" onPress={() => router.push(hero.play as Href)} style={({ pressed }) => [buttonLook.filled, { flex: 1, height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.85 : 1 }]}>
              <Feather name="play" size={17} color={colors.buttonInk} />
              <Text style={{ color: colors.buttonInk, fontSize: 15, fontWeight: '700' }}>{t('player.play')}</Text>
            </FocusPressable>
            {hero.saved && (
              <FocusPressable
                accessibilityRole="button"
                accessibilityState={{ selected: saved, busy }}
                accessibilityLabel={saved ? t('actions.removeWatchlist') : t('actions.addWatchlist')}
                onPress={() => void toggle()}
                style={({ pressed }) => [buttonLook.outlined, { flex: 1, height: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(29,28,37,0.6)', opacity: pressed ? 0.85 : 1 }]}
              >
                {busy ? <ActivityIndicator size="small" color={OUTLINE_INK} /> : <Feather name={saved ? 'check' : 'plus'} size={17} color={OUTLINE_INK} />}
                <Text style={{ color: OUTLINE_INK, fontSize: 15, fontWeight: '700' }}>{t('actions.watchlist')}</Text>
              </FocusPressable>
            )}
          </View>
        </View>
      </FocusPressable>
    </View>
  );
}

/** Continue Watching on a phone: standing cards with a play button, progress, and what is left. */
export function ContinueTallShelf({ title, items }: { title: string; items: ContinueItem[] }) {
  const { t } = useSession();
  const wide = useWide();
  const w = wide ? 170 : 148;
  if (!items.length) return null;
  return (
    <View style={{ marginBottom: 24 }}>
      <Text style={styles.heading}>{title}</Text>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(c) => `${c.type}-${c.id}`}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
        showsHorizontalScrollIndicator={false}
        renderItem={({ item }) => {
          const left = timeLeft(item, t);
          const line = [item.type === 'episode' ? continueLine(item, t) : null, left].filter(Boolean).join(' · ');
          return (
            <View style={{ width: w, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)' }}>
              <FocusPressable accessibilityRole="button" accessibilityLabel={`${item.title}, ${t('player.play')}`} onPress={() => router.push(resumeHref(item.type, item.id) as Href)}>
                {(focused) => (
                  <Lift focused={focused}>
                    <View style={{ width: w, height: Math.round(w * 1.35), alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised }}>
                      <Artwork path={item.posterPath ?? item.imagePath} size="w342" label={item.title} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} />
                      <View style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: '#fff', backgroundColor: 'rgba(20,18,28,0.45)', alignItems: 'center', justifyContent: 'center' }}>
                        <Feather name="play" size={18} color="#fff" style={{ marginLeft: 2 }} />
                      </View>
                    </View>
                  </Lift>
                )}
              </FocusPressable>
              <View style={{ height: 3, backgroundColor: colors.line }}>
                <View style={{ height: 3, width: `${Math.round(Math.max(0, Math.min(100, item.percent)))}%`, backgroundColor: colors.accent }} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, paddingVertical: 7, gap: 6 }}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: '600' }}>{item.title}</Text>
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{line || ' '}</Text>
                </View>
                <FocusPressable
                  accessibilityRole="button"
                  accessibilityLabel={t('home.info')}
                  hitSlop={10}
                  onPress={() => {
                    rememberFor(continuePreview(item));
                    router.push((item.type === 'movie' ? `/movie/${item.id}` : item.showId ? `/show/${item.showId}` : resumeHref(item.type, item.id)) as Href);
                  }}
                >
                  <Feather name="info" size={18} color={colors.muted} />
                </FocusPressable>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}
