import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { api } from '../lib/api';
import { connection } from '../lib/connection';
import { flushSpots } from '../lib/progress';
import { useT } from '../i18n';

/** Shorter gaps than this are not worth a notice. */
export const NOTICE_AFTER_MS = 2000;
const ASK_EVERY_MS = 2000;

/**
 * A small notice while the server does not answer (an update, a restart, the network). It asks until
 * the server is back; then whatever failed loads again and kept progress is sent. Not over the
 * player: the film itself comes straight from the server and plays on.
 */
export function ConnectionNotice() {
  const { t } = useT();
  const qc = useQueryClient();
  const { pathname } = useLocation();
  const lost = useSyncExternalStore(connection.subscribe, connection.isLost);
  const [shown, setShown] = useState(false);
  const before = useRef(false);

  useEffect(() => {
    if (!lost) {
      if (before.current) {
        void qc.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });
        void flushSpots().then((n) => {
      if (n > 0) void qc.invalidateQueries({ queryKey: ['home'] });
    });
      }
      before.current = false;
      setShown(false);
      return;
    }
    before.current = true;
    const show = setTimeout(() => setShown(true), NOTICE_AFTER_MS);
    // Every answer tells the connection store; one question at a time.
    let stopped = false;
    let ask: ReturnType<typeof setTimeout>;
    const next = () => {
      ask = setTimeout(() => void api.get('/api/server/info').catch(() => undefined).finally(() => !stopped && next()), ASK_EVERY_MS);
    };
    next();
    return () => {
      stopped = true;
      clearTimeout(show);
      clearTimeout(ask);
    };
  }, [lost, qc]);

  if (!shown || pathname.startsWith('/play/')) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[max(4.5rem,env(safe-area-inset-top))] z-[90] flex justify-center px-4">
      <div className="flex items-center gap-2.5 rounded-full border border-line bg-raised px-4 py-2 text-sm shadow-2xl">
        <LoaderCircle className="size-4 shrink-0 animate-spin text-muted" aria-hidden />
        <span>{t('errors.connectionLost')}</span>
      </div>
    </div>
  );
}
