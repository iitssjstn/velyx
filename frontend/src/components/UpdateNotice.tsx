import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpCircle, Check, Copy, Download, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { laterVersion, rememberLater, showsUpdate, updateCommand } from '../lib/update';
import type { UpdateInfo } from '../lib/types';
import { useT } from '../i18n';
import { Modal } from './Modal';

/**
 * Next to Account, for administrators: a newer Vidalune is out. A linked server hears it within five
 * minutes of a release (with its heartbeat); the window says how to update this kind of install.
 * *Later* hides it in this browser until an even newer version comes.
 */
export function UpdateNotice({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const { t } = useT();
  const admin = user?.role === 'admin';
  const { data } = useQuery({
    queryKey: ['admin-update'],
    queryFn: () => api.get<UpdateInfo>('/api/admin/update'),
    enabled: admin,
    retry: false,
    refetchInterval: 5 * 60 * 1000,
    staleTime: 60 * 1000,
  });
  const [later, setLater] = useState(laterVersion);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!admin || !data || !showsUpdate(data, later)) return null;
  const command = updateCommand(data.install);
  const site = data.url ? new URL(data.url).origin : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (plain http): the command is there to select.
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t('nav.updateTitle', { version: data.latest ?? '' })}
        aria-label={t('nav.updateTitle', { version: data.latest ?? '' })}
        className={`flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-accent transition-colors hover:bg-accent/10 ${compact ? 'size-10 justify-center rounded-full px-0' : ''}`}
      >
        <span className="relative">
          <ArrowUpCircle className="size-[1.2rem]" />
          <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-accent" />
        </span>
        {!compact && <span className="hidden lg:inline">{t('nav.update')}</span>}
      </button>
      <Modal title={t('nav.updateTitle', { version: data.latest ?? '' })} open={open} onClose={() => setOpen(false)}>
        <div className="space-y-4 text-sm">
          <p className="text-muted">{t('nav.updateCurrent', { current: data.current })}</p>
          <div>
            <p className="mb-2 font-medium text-ink">{t('nav.updateHow')}</p>
            {command ? (
              <>
                <p className="mb-2 text-muted">{data.install === 'docker' ? t('nav.updateDocker') : t('nav.updateDeb')}</p>
                <div className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2">
                  <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap text-ink select-all">{command}</code>
                  <button type="button" onClick={copy} className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-raised hover:text-ink">
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copied ? t('nav.updateCopied') : t('nav.updateCopy')}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-muted">{data.install === 'windows' ? t('nav.updateWindows') : t('nav.updateOther')}</p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (data.latest) rememberLater(data.latest);
                setLater(data.latest);
                setOpen(false);
              }}
              className="rounded-lg border-2 border-outline px-4 py-2 text-outline-ink hover:bg-raised"
            >
              {t('nav.updateLater')}
            </button>
            {data.install === 'windows' && site && (
              <a href={`${site}/download/windows`} className="flex items-center gap-2 rounded-lg bg-button px-4 py-2 font-semibold text-button-ink shadow-glow">
                <Download className="size-4" />
                Windows
              </a>
            )}
            {data.url && (
              <a href={data.url} target="_blank" rel="noreferrer" className={`flex items-center gap-2 rounded-lg px-4 py-2 font-medium ${data.install === 'windows' ? 'border border-outline text-ink hover:bg-raised' : 'bg-button text-button-ink shadow-glow'}`}>
                <ExternalLink className="size-4" />
                {t('nav.updateNotes')}
              </a>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
