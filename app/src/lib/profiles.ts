import type { Profile } from './types';

/** The colours of the profile pictures (the server keeps the name), as on the website. */
export const PROFILE_COLORS: Record<string, string> = {
  violet: '#a98bf0',
  blue: '#7fa8f0',
  teal: '#5fc9cf',
  green: '#6fd08e',
  amber: '#ecc663',
  orange: '#f29b5c',
  red: '#ef6f6a',
  pink: '#ee8fc3',
};

export function profileColor(color: string | null | undefined): string {
  return PROFILE_COLORS[color ?? ''] ?? PROFILE_COLORS.violet!;
}

/** The first letter shown in a profile's round picture. */
export function profileInitial(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || '?';
}

/** A PIN as the server takes it: exactly 4 digits. */
export function validPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/** Only digits, at most 4 (what a PIN field keeps of what is typed). */
export function pinInput(text: string): string {
  return text.replace(/\D/g, '').slice(0, 4);
}

/**
 * "Who's watching?" is asked once each time the app starts, when the account has more than one
 * profile (the way streaming apps do on a shared TV).
 */
export function createProfileGate() {
  let asked = false;
  return {
    shouldAsk(profile: Pick<Profile, 'count'> | null | undefined): boolean {
      return !asked && (profile?.count ?? 1) > 1;
    },
    done(): void {
      asked = true;
    },
    /** Ask again (the TV went back to Home after half an hour: someone else may be watching now). */
    reset(): void {
      asked = false;
    },
  };
}

export const profileGate = createProfileGate();

/** What a profile's line in a list says under its name. */
export function profileFacts(p: Pick<Profile, 'main' | 'maxAge' | 'hasPin'>, t: (key: 'profiles.main' | 'profiles.kids' | 'profiles.locked', params?: Record<string, string | number>) => string): string {
  return [p.main ? t('profiles.main') : null, p.maxAge !== null ? t('profiles.kids', { age: p.maxAge }) : null, p.hasPin ? t('profiles.locked') : null].filter(Boolean).join(' · ');
}

/** The body for adding or changing a profile: the main profile is never a kids profile; an empty PIN keeps it. */
export function profileBody(form: { name: string; color: string; maxAge: number | null; pin: string; removePin: boolean }, main: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = { name: form.name.trim(), color: form.color };
  if (!main) body.maxAge = form.maxAge;
  if (form.pin) body.pin = form.pin;
  else if (form.removePin) body.pin = null;
  return body;
}

/** Names of the profiles a kids profile could switch to because they have no PIN (empty: nothing to warn about). */
export function needPinNames(list: { profiles: Array<Pick<Profile, 'id' | 'name'>>; needPin?: number[] }): string[] {
  return list.profiles.filter((p) => list.needPin?.includes(p.id)).map((p) => p.name);
}
