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
  if (t.id !== null) return t.type === 'movie' ? `/movies/${t.id}` : `/shows/${t.id}`;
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
