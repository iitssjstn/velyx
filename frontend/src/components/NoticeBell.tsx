import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatRelative } from '../lib/format';
import { noticeHref, seasonListText, type Notice } from '../lib/notices';
import { useT } from '../i18n';
import { Artwork } from './Artwork';
import { Modal } from './Modal';

/**
 * Next to Account, for everyone who asked for something: a bell with what came of it (here now, or
 * declined with why). Only there once there is a message; opening it marks them read.
 */
export function NoticeBell({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const { t } = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['notices'],
    queryFn: () => api.get<{ items: Notice[]; unread: number }>('/api/notices'),
    enabled: !!user,
    retry: false,
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });
  const read = useMutation({
    mutationFn: () => api.post('/api/notices/read', {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notices'] }),
  });
  // An older server has no messages (nor this list).
  if (!user || !data || !Array.isArray(data.items) || data.items.length === 0) return null;
  const label = data.unread > 0 ? t('nav.noticesUnread', { count: data.unread }) : t('nav.notices');
  const show = () => {
    setOpen(true);
    if (data.unread > 0) read.mutate();
  };
  return (
    <>
      <button
        type="button"
        onClick={show}
        title={label}
        aria-label={label}
        className={`relative grid size-10 shrink-0 place-items-center text-muted transition-colors hover:bg-raised/60 hover:text-ink ${compact ? 'rounded-full' : 'rounded-lg'}`}
      >
        <Bell className={compact ? 'size-5' : 'size-[1.1rem]'} />
        {data.unread > 0 && (
          <span aria-hidden className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[0.65rem] leading-4 font-semibold text-bg">
            {data.unread > 9 ? '9+' : data.unread}
          </span>
        )}
      </button>
      <Modal title={t('nav.notices')} open={open} onClose={() => setOpen(false)}>
        <ul className="-mx-2 max-h-[60vh] space-y-1 overflow-y-auto">
          {data.items.map((n) => (
            <li key={n.id}>
              <Link to={noticeHref(n)} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-raised">
                <div className="w-10 shrink-0 overflow-hidden rounded-md">
                  <Artwork path={n.posterPath} size="w92" title={n.title} />
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  <p className={`font-medium ${n.read ? 'text-ink' : 'text-accent'}`}>
                    {n.kind === 'requestDeclined'
                      ? t('nav.noticeDeclined', { title: n.title })
                      : n.seasons?.length
                        ? t(n.seasons.length === 1 ? 'nav.noticeAvailableSeason' : 'nav.noticeAvailableSeasons', { title: n.title, seasons: seasonListText(n.seasons, t('nav.noticeAnd')) })
                        : t('nav.noticeAvailable', { title: n.title })}
                  </p>
                  {n.kind === 'requestDeclined' && n.reason && <p className="text-muted">{t('nav.noticeReason', { reason: n.reason })}</p>}
                  <p className="text-xs text-faint">{formatRelative(n.createdAt)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
