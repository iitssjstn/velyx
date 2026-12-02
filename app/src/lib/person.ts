import type { MessageKey, Translate } from './i18n';

/** A person from a cast or crew, as `/api/people/:tmdbId` gives it. */
export interface PersonTitle {
  type: 'movie' | 'show';
  /** On this server: its id; otherwise null. */
  id: number | null;
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  role: string | null;
}

export interface PersonSocials {
  instagram: string | null;
  x: string | null;
  tiktok: string | null;
  facebook: string | null;
  youtube: string | null;
  imdb: string | null;
}

export interface PersonDetails {
  tmdbId: number;
  name: string;
  profilePath: string | null;
  biography: string | null;
  birthday: string | null;
  deathday: string | null;
  age: number | null;
  placeOfBirth: string | null;
  knownFor: string | null;
  socials: PersonSocials;
  library: PersonTitle[];
  other: PersonTitle[];
  complete: boolean;
}

/** The person page, or null when the TMDB id is not known (nothing to open). */
export function personHref(tmdbId: number | null | undefined): string | null {
  return tmdbId && tmdbId > 0 ? `/person/${tmdbId}` : null;
}

/** Where a title opens: its page here, its request page (with Seerr), or nowhere. */
export function personTitleHref(t: PersonTitle, canRequest: boolean): string | null {
  if (t.id !== null) return t.type === 'movie' ? `/movie/${t.id}` : `/show/${t.id}`;
  return canRequest ? `/request/${t.type === 'movie' ? 'movie' : 'tv'}/${t.tmdbId}` : null;
}

const NAMES: Array<[keyof PersonSocials, string]> = [
  ['instagram', 'Instagram'],
  ['x', 'X'],
  ['tiktok', 'TikTok'],
  ['facebook', 'Facebook'],
  ['youtube', 'YouTube'],
  ['imdb', 'IMDb'],
];

/** The accounts that are known, in a fixed order; only https links. */
export function socialLinks(s: PersonSocials): Array<{ key: keyof PersonSocials; name: string; url: string }> {
  return NAMES.flatMap(([key, name]) => (s[key]?.startsWith('https://') ? [{ key, name, url: s[key]! }] : []));
}

const DEPARTMENTS = ['Acting', 'Directing', 'Writing', 'Production', 'Sound', 'Editing'];

/** "Known for" in the viewer's language when it is one of the common ones; otherwise TMDB's word. */
export function knownFor(dept: string | null, t: Translate): string | null {
  if (!dept) return null;
  return DEPARTMENTS.includes(dept) ? t(`person.dept.${dept}` as MessageKey) : dept;
}

/** The facts under the name, one per line ("Born: 4 November 1969 (57 years old)"). */
export function personFacts(p: Pick<PersonDetails, 'birthday' | 'deathday' | 'age' | 'placeOfBirth'>, t: Translate, date: (d: string) => string): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  if (p.birthday) out.push({ label: t('person.born'), value: p.age !== null && !p.deathday ? `${date(p.birthday)} (${t('person.age', { age: p.age })})` : date(p.birthday) });
  if (p.deathday) out.push({ label: t('person.died'), value: p.age !== null ? `${date(p.deathday)} (${t('person.ageAtDeath', { age: p.age })})` : date(p.deathday) });
  if (p.placeOfBirth) out.push({ label: t('person.from'), value: p.placeOfBirth });
  return out;
}
