import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Settings2 } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { validPin } from '../lib/profiles';
import type { Profile, ProfileList } from '../lib/types';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { useT } from '../i18n';

/**
 * "Who's watching?": the profiles of this account, full screen. Asked once per tab when the account
 * has more than one profile, and from the account menu. `onChosen` runs after a switch.
 */
export function ProfilesPage({ onChosen }: { onChosen?: () => void }) {
  const { t } = useT();
  const { switchProfile } = useAuth();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ['profiles'], queryFn: () => api.get<ProfileList>('/api/profiles') });
  const [asking, setAsking] = useState<Profile | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = async (p: Profile, code?: string) => {
    setBusy(true);
    setError(null);
    try {
      await switchProfile(p.id, code);
      if (onChosen) onChosen();
      else navigate('/');
    } catch (err) {
      setError(errorMessage(err));
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  const pick = (p: Profile) => {
    // The current one needs no PIN; another one with a PIN asks for it first.
    if (p.hasPin && p.id !== list.data?.current) {
      setAsking(p);
      setPin('');
      setError(null);
    } else void choose(p);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (asking && validPin(pin)) void choose(asking, pin);
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 py-12">
      <div className="mb-12">
        <Logo />
      </div>
      {asking ? (
        <form onSubmit={submit} className="flex w-full max-w-xs flex-col items-center gap-4 text-center">
          <ProfileAvatar profile={asking} size={96} />
          <h1 className="font-display text-2xl font-semibold">{t('profiles.pinFor', { name: asking.name })}</h1>
          <p className="text-sm text-muted">{t('profiles.pinHint')}</p>
          <input
            className="input w-40 text-center text-2xl tracking-[0.6em]"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            autoFocus
            aria-label={t('profiles.pinFor', { name: asking.name })}
            value={pin}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 4);
              setPin(v);
              if (v.length === 4 && !busy) void choose(asking, v);
            }}
          />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button variant="ghost" onClick={() => setAsking(null)}>
            {t('profiles.cancel')}
          </Button>
        </form>
      ) : (
        <>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{t('profiles.whoIsWatching')}</h1>
          {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
          <ul className="mt-10 flex max-w-3xl flex-wrap justify-center gap-6 sm:gap-10">
            {list.data?.profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => pick(p)}
                  className="group flex w-28 flex-col items-center gap-3 rounded-2xl p-2 outline-none sm:w-32"
                  aria-label={[p.name, p.maxAge !== null ? t('profiles.kids', { age: p.maxAge }) : null, p.hasPin ? t('profiles.locked') : null].filter(Boolean).join(', ')}
                >
                  <span className="rounded-full ring-0 ring-ink transition group-hover:shadow-lift group-hover:ring-4 group-focus-visible:ring-4">
                    <ProfileAvatar profile={p} size={104} showLock />
                  </span>
                  <span className={`truncate text-sm ${p.id === list.data.current ? 'font-semibold text-ink' : 'text-muted group-hover:text-ink'}`}>{p.name}</span>
                  {p.maxAge !== null && <span className="-mt-2 rounded-full bg-raised px-2 py-0.5 text-[11px] text-muted">{t('profiles.kids', { age: p.maxAge })}</span>}
                </button>
              </li>
            ))}
          </ul>
          {list.data?.canManage && (
            <Link to="/account/profiles" onClick={() => onChosen?.()} className="mt-12 inline-flex items-center gap-2 rounded-lg border-2 border-outline px-4 py-2 text-sm text-outline-ink hover:bg-raised">
              <Settings2 className="size-4" aria-hidden="true" />
              {t('profiles.manage')}
            </Link>
          )}
        </>
      )}
    </div>
  );
}
