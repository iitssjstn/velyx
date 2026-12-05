/**
 * Age ratings (from TMDB's release dates of a movie and content ratings of a show) as one age: the
 * youngest age a title is meant for. A kids profile sees a title only when this is known and at or
 * below its limit.
 */

/** One country's rating of a title, as TMDB gives it. */
export interface CountryRating {
  country: string;
  certification: string;
}

/** The countries whose rating counts, in this order: the first one with a known rating decides. */
const COUNTRIES = ['NL', 'US', 'GB', 'DE', 'BE', 'FR', 'IE', 'AU', 'CA'] as const;

const NAMED: Record<string, Record<string, number>> = {
  NL: { AL: 0 },
  US: { G: 0, PG: 8, 'PG-13': 13, R: 17, 'NC-17': 18, 'TV-Y': 0, 'TV-Y7': 7, 'TV-G': 0, 'TV-PG': 10, 'TV-14': 14, 'TV-MA': 17 },
  GB: { U: 0, UC: 0, PG: 8, '12A': 12, '12': 12, '15': 15, '18': 18, R18: 18 },
  BE: { AL: 0, KT: 0, ALL: 0, EA: 16, KNT: 16 },
  FR: { U: 0, TP: 0 },
  IE: { G: 0, PG: 8, '12A': 12 },
  AU: { G: 0, PG: 8, M: 15, 'MA15+': 15, 'R18+': 18, 'X18+': 18, C: 0, P: 0 },
  CA: { G: 0, PG: 8, '14A': 14, '18A': 18, R: 18, A: 18, C: 0, C8: 8, '14+': 14, '18+': 18 },
};

/** The age a country's rating stands for, or null when it says nothing ("NR", empty). */
export function ageOf(country: string, certification: string): number | null {
  const c = certification.trim().toUpperCase();
  if (!c) return null;
  const named = NAMED[country]?.[c];
  if (named !== undefined) return named;
  // Most countries use plain ages ("12", "16+", "FSK 12", "-12").
  const m = /^(?:FSK\s*)?-?(\d{1,2})\+?$/.exec(c);
  return m ? Math.min(18, Number(m[1])) : null;
}

/** The rating that counts and the age it means (both null when no country has a usable one). */
export function pickRating(ratings: CountryRating[]): { certification: string | null; minAge: number | null } {
  for (const country of COUNTRIES) {
    for (const r of ratings) {
      if (r.country !== country) continue;
      const age = ageOf(country, r.certification);
      if (age !== null) return { certification: `${country} ${r.certification.trim()}`, minAge: age };
    }
  }
  return { certification: null, minAge: null };
}

interface ReleaseDates {
  results?: Array<{ iso_3166_1: string; release_dates?: Array<{ certification?: string; type?: number }> }>;
}
interface ContentRatings {
  results?: Array<{ iso_3166_1: string; rating?: string }>;
}

/** TMDB's answer for a movie (`/movie/{id}/release_dates`): every release's rating per country. */
export function fromReleaseDates(r: ReleaseDates): CountryRating[] {
  const out: CountryRating[] = [];
  for (const c of r.results ?? []) {
    // Theatrical releases first (type 3), then the rest: a later DVD can carry another rating.
    const dates = [...(c.release_dates ?? [])].sort((a, b) => (a.type === 3 ? -1 : 0) - (b.type === 3 ? -1 : 0));
    for (const d of dates) if (d.certification?.trim()) out.push({ country: c.iso_3166_1, certification: d.certification });
  }
  return out;
}

/** TMDB's answer for a show (`/tv/{id}/content_ratings`). */
export function fromContentRatings(r: ContentRatings): CountryRating[] {
  return (r.results ?? []).filter((c) => c.rating?.trim()).map((c) => ({ country: c.iso_3166_1, certification: c.rating! }));
}
