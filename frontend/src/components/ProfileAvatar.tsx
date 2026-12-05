import { Lock } from 'lucide-react';
import { profileColor } from '../lib/profiles';
import type { Profile } from '../lib/types';

/** A profile's round picture: its photo, or its first letter on its colour. */
export function ProfileAvatar({ profile, size = 36, showLock = false }: { profile: Pick<Profile, 'name' | 'color' | 'avatarUrl' | 'hasPin'>; size?: number; showLock?: boolean }) {
  const inner = profile.avatarUrl ? (
    <img src={profile.avatarUrl} alt="" width={size} height={size} className="size-full rounded-full object-cover" />
  ) : (
    <span aria-hidden="true" className="grid size-full place-items-center rounded-full font-display font-semibold text-bg" style={{ fontSize: size * 0.42, background: profileColor(profile.color) }}>
      {profile.name.slice(0, 1).toUpperCase() || '?'}
    </span>
  );
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {inner}
      {showLock && profile.hasPin && (
        <span className="absolute -right-1 -bottom-1 grid place-items-center rounded-full border-2 border-bg bg-surface text-muted" style={{ width: size * 0.32, height: size * 0.32 }}>
          <Lock style={{ width: size * 0.16, height: size * 0.16 }} aria-hidden="true" />
        </span>
      )}
    </span>
  );
}
