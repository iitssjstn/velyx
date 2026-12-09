import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useNotices } from './useNotices';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';

/**
 * On Home (phone), next to the cast button: a bell once a request of yours came to something (here
 * now, or declined). It opens the messages; the dot counts the new ones.
 */
export function NoticeBadge({ size = 24 }: { size?: number }) {
  const { t } = useSession();
  const q = useNotices();
  if (!q.data || !Array.isArray(q.data.items) || q.data.items.length === 0) return null;
  const unread = q.data.unread;
  const label = unread > 0 ? t('notices.unread', { count: unread }) : t('notices.title');
  return (
    <Pressable onPress={() => router.push('/notices')} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 4 }}>
      <Feather name="bell" size={size} color={colors.ink} />
      {unread > 0 && (
        <View style={{ position: 'absolute', top: 0, right: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.bg, fontSize: 10, fontWeight: '700' }}>{unread > 9 ? '9+' : unread}</Text>
        </View>
      )}
    </Pressable>
  );
}
