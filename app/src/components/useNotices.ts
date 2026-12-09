import { useQuery } from '@tanstack/react-query';
import { useSession } from '../lib/session';
import type { NoticeList } from '../lib/notices';

/** Your messages about requests (asked again every few minutes). */
export function useNotices() {
  const { api, serverUrl, user } = useSession();
  return useQuery({
    queryKey: [serverUrl, 'notices'],
    queryFn: () => api.get<NoticeList>('/api/notices'),
    enabled: !!user,
    retry: false,
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });
}
