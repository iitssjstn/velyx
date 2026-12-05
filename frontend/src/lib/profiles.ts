import type { Profile } from './types';

/** The colours of the profile pictures (the server keeps the name). */
export const PROFILE_COLORS: Record<string, string> = {
  violet: 'oklch(0.72 0.14 295)',
  blue: 'oklch(0.72 0.13 250)',
  teal: 'oklch(0.75 0.11 195)',
  green: 'oklch(0.76 0.14 150)',
  amber: 'oklch(0.82 0.14 85)',
  orange: 'oklch(0.75 0.15 55)',
  red: 'oklch(0.68 0.17 25)',
  pink: 'oklch(0.75 0.14 350)',
};

export function profileColor(color: string | null | undefined): string {
  return PROFILE_COLORS[color ?? ''] ?? PROFILE_COLORS.violet!;
}

const CHOSEN_KEY = 'vl-profile-chosen';

/**
 * Whether to ask "Who's watching?": the account has more than one profile and nobody chose one in
 * this tab yet (a new tab or a new visit asks again, the way streaming services do).
 */
export function shouldAskProfile(profile: Pick<Profile, 'count'> | null | undefined): boolean {
  if (!profile || (profile.count ?? 1) < 2) return false;
  try {
    return sessionStorage.getItem(CHOSEN_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markProfileChosen(): void {
  try {
    sessionStorage.setItem(CHOSEN_KEY, '1');
  } catch {
    // Private mode: the question comes back next time, which is fine.
  }
}

/** A PIN as the server takes it: exactly 4 digits. */
export function validPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}
