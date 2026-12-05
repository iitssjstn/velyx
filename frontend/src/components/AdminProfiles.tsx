import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Profile } from '../lib/types';
import { Button } from './Button';
import { ProfileAvatar } from './ProfileAvatar';
import { toast } from './Toast';
import { useT } from '../i18n';

/** Admin → Users → a user's profiles: remove a forgotten PIN, or a profile. */
export function AdminProfiles({ userId }: { userId: number }) {
  const { t } = useT();
  const qc = useQueryClient();
  const key = ['admin-profiles', userId];
  const list = useQuery({ queryKey: key, queryFn: () => api.get<Profile[]>(`/api/users/${userId}/profiles`) });
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: key });
    toast.success(msg);
  };
  const unpin = useMutation({ mutationFn: (id: number) => api.del(`/api/users/${userId}/profiles/${id}/pin`), onSuccess: () => done(t('profiles.saved')), onError: (e) => toast.error(e) });
  const remove = useMutation({ mutationFn: (id: number) => api.del(`/api/users/${userId}/profiles/${id}`), onSuccess: () => done(t('profiles.removed')), onError: (e) => toast.error(e) });
  return (
    <ul className="divide-y divide-line/60">
      {list.data?.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
          <ProfileAvatar profile={p} size={36} showLock />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{p.name}</p>
            <p className="text-xs text-faint">{[p.main ? t('profiles.main') : null, p.maxAge !== null ? t('profiles.kids', { age: p.maxAge }) : null, p.hasPin ? t('profiles.locked') : null].filter(Boolean).join(' · ')}</p>
          </div>
          {p.hasPin && (
            <Button variant="ghost" size="sm" loading={unpin.isPending && unpin.variables === p.id} onClick={() => unpin.mutate(p.id)}>
              {t('profiles.pinRemove')}
            </Button>
          )}
          {!p.main && (
            <Button variant="danger" size="sm" loading={remove.isPending && remove.variables === p.id} onClick={() => window.confirm(t('profiles.removeConfirm', { name: p.name })) && remove.mutate(p.id)}>
              {t('profiles.remove')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
