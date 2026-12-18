import { Pressable } from 'react-native';
import { Redirect, router } from 'expo-router';
import { BottomTabBar, Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { CastMiniBar } from '../../components/CastMiniBar';
import { TV } from '../../components/screen';
import { TV_TOP_BAR, TvTopBar } from '../../components/TvTopBar';
import { tabShown } from '../../lib/phoneHome';
import { useSession } from '../../lib/session';
import { signedOutRoute } from '../../lib/start';
import { profileGate } from '../../lib/profiles';
import { colors } from '../../lib/theme';

type IconName = React.ComponentProps<typeof Feather>['name'];
const icon = (name: IconName) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Feather name={name} color={color as string} size={size} />;
  };

/** Screens without a tab on a phone (Movies, TV shows, Genres; Admin): a back arrow to where they open from. */
const backTo = (href: '/home' | '/account', label: string) =>
  TV
    ? {}
    : {
      headerLeft: () => (
        <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={12} onPress={() => router.navigate(href)} style={{ paddingHorizontal: 16 }}>
          <Feather name="arrow-left" size={22} color={colors.ink} />
        </Pressable>
      ),
    };

export default function TabsLayout() {
  const { signedIn, sessionEnded, t, user, api, serverUrl } = useSession();
  // Music gets a tab on a TV once the server has music (a kids profile sees no music).
  const music = useQuery({
    queryKey: [serverUrl, 'music'],
    queryFn: () => api.get<{ enabled: boolean; albums: number }>('/api/music'),
    enabled: TV && signedIn,
    staleTime: 5 * 60_000,
  });
  const musicTab = TV && !!music.data?.enabled && music.data.albums > 0;
  // The one place that leaves the tabs when nobody is signed in (also after Sign out).
  if (!signedIn) return <Redirect href={signedOutRoute(sessionEnded)} />;
  // More than one profile on this account: "Who's watching?" first, once per app start.
  if (profileGate.shouldAsk(user?.profile)) return <Redirect href="/profiles" />;
  return (
    <Tabs
      // On a phone, the music that plays and what plays on the Chromecast sit just above the tabs.
      tabBar={(props) => (TV ? <TvTopBar {...props} /> : <><CastMiniBar /><BottomTabBar {...props} /></>)}
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.ink,
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.line },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        // On a TV the bar lies over the screens (Home's hero runs under it), so they start under it.
        sceneStyle: { backgroundColor: colors.bg, ...(TV ? { paddingTop: TV_TOP_BAR } : {}) },
        // On a TV the tabs are a bar at the top, as on the website (TvTopBar).
        ...(TV ? { tabBarPosition: 'top' as const } : {}),
      }}
    >
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), headerShown: false, tabBarIcon: icon('home'), ...(TV ? { sceneStyle: { backgroundColor: colors.bg } } : {}) }} />
      {/* On a TV the bar at the top already names the screen, so no header under it; search keeps away from the screen's edge. */}
      <Tabs.Screen name="search" options={{ title: t('tabs.search'), headerShown: false, tabBarIcon: icon('search'), ...(TV ? { sceneStyle: { backgroundColor: colors.bg, paddingHorizontal: 32, paddingTop: TV_TOP_BAR } } : {}) }} />
      {/* On a phone Movies, TV shows and Genres open from the buttons at the top of Home (no tab, still a screen). */}
      <Tabs.Screen name="movies" options={{ title: t('tabs.movies'), headerShown: !TV, tabBarIcon: icon('film'), href: tabShown('movies', TV) ? undefined : null, ...backTo('/home', t('tabs.home')) }} />
      <Tabs.Screen name="shows" options={{ title: t('tabs.shows'), headerShown: !TV, tabBarIcon: icon('tv'), href: tabShown('shows', TV) ? undefined : null, ...backTo('/home', t('tabs.home')) }} />
      <Tabs.Screen name="genres" options={{ title: t('tabs.genres'), headerShown: !TV, tabBarIcon: icon('grid'), href: tabShown('genres', TV) ? undefined : null, ...backTo('/home', t('tabs.home')) }} />
      {/* Watchlist and favorites in one place, on a phone (on a TV they are under Account). */}
      <Tabs.Screen name="mylist" options={{ title: t('tabs.mylist'), headerShown: true, tabBarIcon: icon('bookmark'), href: tabShown('mylist', TV) ? undefined : null }} />
      <Tabs.Screen name="tvmusic" options={{ title: t('music.title'), headerShown: false, tabBarIcon: icon('music'), href: musicTab ? undefined : null, ...(TV ? { sceneStyle: { backgroundColor: colors.bg, paddingHorizontal: 32, paddingTop: TV_TOP_BAR } } : {}) }} />
      <Tabs.Screen name="account" options={{ title: t('tabs.account'), headerShown: !TV, tabBarIcon: icon('user') }} />
      {/* Administrators on a phone or tablet open Admin from Account (no tab of its own). */}
      <Tabs.Screen name="admin" options={{ title: t('tabs.admin'), headerShown: true, tabBarIcon: icon('sliders'), href: null, ...backTo('/account', t('tabs.account')) }} />
    </Tabs>
  );
}
