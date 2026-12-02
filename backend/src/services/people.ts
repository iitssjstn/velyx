import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { credits, movies, people, shows } from '../db/schema.js';
import { scopeCondition, type LibraryScope } from './access.js';
import { TmdbError, type TmdbClient, type TmdbPerson, type TmdbPersonCredit } from './tmdb.js';

/**
 * A person from a cast or crew: who they are (TMDB) and what they were in, split into what is on
 * this server (for this user) and the rest. TMDB's answer is kept a day per person and language.
 */
const PERSON_FOR_MS = 24 * 60 * 60_000;
const MAX_KEPT = 500;
/** Talk shows and news: appearances as themselves, not roles. */
const NOT_ROLES = new Set([10767, 10763]);
/** At most this many titles outside the library. */
const MAX_OTHER = 60;

export interface PersonSocials {
  instagram: string | null;
  x: string | null;
  tiktok: string | null;
  facebook: string | null;
  youtube: string | null;
  imdb: string | null;
}

export interface PersonTitle {
  type: 'movie' | 'show';
  /** On this server: its id here; otherwise null. */
  id: number | null;
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  role: string | null;
}

export interface PersonView {
  tmdbId: number;
  name: string;
  profilePath: string | null;
  biography: string | null;
  birthday: string | null;
  deathday: string | null;
  /** Age today, or at death. */
  age: number | null;
  placeOfBirth: string | null;
  knownFor: string | null;
  socials: PersonSocials;
  /** Titles on this server the user can see, newest first. */
  library: PersonTitle[];
  /** Other titles (from TMDB), newest first; empty when TMDB cannot be asked. */
  other: PersonTitle[];
  /** False when only what this server knows could be shown (TMDB not available). */
  complete: boolean;
}

/** Whole years between two dates ("YYYY-MM-DD"); null without a valid birthday. */
export function ageOf(birthday: string | null | undefined, until: string | null | undefined, today = new Date()): number | null {
  const born = parseDate(birthday);
  if (!born) return null;
  const end = parseDate(until) ?? { y: today.getUTCFullYear(), m: today.getUTCMonth() + 1, d: today.getUTCDate() };
  let age = end.y - born.y;
  if (end.m < born.m || (end.m === born.m && end.d < born.d)) age--;
  return age >= 0 && age < 130 ? age : null;
}

function parseDate(s: string | null | undefined): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

const handle = (v: string | null | undefined) => (v && /^[\w.\-@]{1,100}$/.test(v) ? v.replace(/^@/, '') : null);

/** Links to the person's accounts (only well-formed handles; nothing else is passed on). */
export function socialsOf(ids: TmdbPerson['external_ids']): PersonSocials {
  const e = ids ?? {};
  const h = { instagram: handle(e.instagram_id), x: handle(e.twitter_id), tiktok: handle(e.tiktok_id), facebook: handle(e.facebook_id), youtube: handle(e.youtube_id) };
  const imdb = e.imdb_id && /^nm\d{1,10}$/.test(e.imdb_id) ? e.imdb_id : null;
  return {
    instagram: h.instagram ? `https://www.instagram.com/${h.instagram}` : null,
    x: h.x ? `https://x.com/${h.x}` : null,
    tiktok: h.tiktok ? `https://www.tiktok.com/@${h.tiktok}` : null,
    facebook: h.facebook ? `https://www.facebook.com/${h.facebook}` : null,
    youtube: h.youtube ? `https://www.youtube.com/${h.youtube.startsWith('UC') ? `channel/${h.youtube}` : `@${h.youtube}`}` : null,
    imdb: imdb ? `https://www.imdb.com/name/${imdb}` : null,
  };
}

const yearOf = (d: string | undefined) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/** Every title once (a person can have several roles in one), with their roles joined; talk shows and news left out. */
export function titlesOf(person: TmdbPerson): Array<{ mediaType: 'movie' | 'tv'; tmdbId: number; title: string; year: number | null; posterPath: string | null; role: string | null; popularity: number }> {
  const all: TmdbPersonCredit[] = [...(person.combined_credits?.cast ?? []), ...(person.combined_credits?.crew ?? [])];
  const byKey = new Map<string, { mediaType: 'movie' | 'tv'; tmdbId: number; title: string; year: number | null; posterPath: string | null; roles: string[]; popularity: number }>();
  for (const c of all) {
    if (c.media_type !== 'movie' && c.media_type !== 'tv') continue;
    if (c.genre_ids?.some((g) => NOT_ROLES.has(g))) continue;
    const title = c.title ?? c.name;
    if (!title) continue;
    const key = `${c.media_type}:${c.id}`;
    const role = (c.character ?? c.job ?? '').trim();
    const cur = byKey.get(key);
    if (cur) {
      if (role && !cur.roles.includes(role)) cur.roles.push(role);
      continue;
    }
    byKey.set(key, { mediaType: c.media_type, tmdbId: c.id, title, year: yearOf(c.release_date ?? c.first_air_date), posterPath: c.poster_path ?? null, roles: role ? [role] : [], popularity: c.popularity ?? 0 });
  }
  return [...byKey.values()]
    .map(({ roles, ...t }) => ({ ...t, role: roles.length ? roles.slice(0, 3).join(', ') : null }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.popularity - a.popularity);
}

export class PeopleLookup {
  private readonly cache = new Map<string, { at: number; person: TmdbPerson }>();

  constructor(
    private readonly db: DB,
    private readonly tmdb: TmdbClient,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** The person by their TMDB id, or null when neither TMDB nor this server knows them. */
  async get(tmdbId: number, scope: LibraryScope): Promise<PersonView | null> {
    const person = await this.fromTmdb(tmdbId);
    const local = this.db.select().from(people).where(eq(people.tmdbId, tmdbId)).get();
    if (!person && !local) return null;
    const known = person ? titlesOf(person) : [];
    const library = this.libraryTitles(tmdbId, known, scope);
    const here = new Set(library.map((t) => `${t.type === 'movie' ? 'movie' : 'tv'}:${t.tmdbId}`));
    const other: PersonTitle[] = known
      .filter((t) => !here.has(`${t.mediaType}:${t.tmdbId}`))
      .slice(0, MAX_OTHER)
      .map((t) => ({ type: t.mediaType === 'movie' ? 'movie' : 'show', id: null, tmdbId: t.tmdbId, title: t.title, year: t.year, posterPath: t.posterPath, role: t.role }));
    return {
      tmdbId,
      name: person?.name ?? local!.name,
      profilePath: person?.profile_path ?? local?.profilePath ?? null,
      biography: person?.biography?.trim() || null,
      birthday: person?.birthday ?? null,
      deathday: person?.deathday ?? null,
      age: ageOf(person?.birthday, person?.deathday, new Date(this.now())),
      placeOfBirth: person?.place_of_birth ?? null,
      knownFor: person?.known_for_department ?? null,
      socials: socialsOf(person?.external_ids),
      library,
      other,
      complete: Boolean(person),
    };
  }

  /** TMDB's answer, in the metadata language (English biography when there is none in that language). */
  private async fromTmdb(tmdbId: number): Promise<TmdbPerson | null> {
    if (!this.tmdb.configured) return null;
    const language = this.tmdb.language();
    const key = `${tmdbId}:${language}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < PERSON_FOR_MS) return hit.person;
    try {
      const person = await this.tmdb.person(tmdbId, language);
      if (!person.biography?.trim() && !language.startsWith('en')) {
        const en = await this.tmdb.person(tmdbId, 'en-US').catch(() => null);
        if (en?.biography) person.biography = en.biography;
      }
      if (this.cache.size >= MAX_KEPT) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, { at: this.now(), person });
      return person;
    } catch (err) {
      if (err instanceof TmdbError && err.status === 404) return null;
      // TMDB or vidalune.com away: what this server knows is shown, and TMDB is asked again next time.
      return null;
    }
  }

  /** What this person was in on this server: from TMDB's list, and from the cast and crew stored here. */
  private libraryTitles(tmdbId: number, known: ReturnType<typeof titlesOf>, scope: LibraryScope): PersonTitle[] {
    const roleOf = new Map(known.map((t) => [`${t.mediaType}:${t.tmdbId}`, t.role]));
    const movieIds = known.filter((t) => t.mediaType === 'movie').map((t) => t.tmdbId);
    const showIds = known.filter((t) => t.mediaType === 'tv').map((t) => t.tmdbId);
    const local = this.db
      .select({ movieId: credits.movieId, showId: credits.showId, role: credits.role })
      .from(credits)
      .innerJoin(people, eq(people.id, credits.personId))
      .where(eq(people.tmdbId, tmdbId))
      .all();
    const localRole = new Map<string, string | null>();
    for (const c of local) {
      const k = c.movieId ? `m${c.movieId}` : `s${c.showId}`;
      if (!localRole.has(k) || (!localRole.get(k) && c.role)) localRole.set(k, c.role);
    }
    const localMovies = local.flatMap((c) => (c.movieId ? [c.movieId] : []));
    const localShows = local.flatMap((c) => (c.showId ? [c.showId] : []));
    const out: PersonTitle[] = [];
    const seen = new Set<string>();
    const movieRows = this.db
      .select({ id: movies.id, tmdbId: movies.tmdbId, title: movies.title, year: movies.year, posterPath: movies.posterPath })
      .from(movies)
      .where(and(isNotNull(movies.tmdbId), inArray(movies.tmdbId, movieIds.length ? movieIds : [-1]), scopeCondition(scope, movies.libraryId)))
      .all()
      .concat(
        localMovies.length
          ? this.db
              .select({ id: movies.id, tmdbId: movies.tmdbId, title: movies.title, year: movies.year, posterPath: movies.posterPath })
              .from(movies)
              .where(and(inArray(movies.id, localMovies), scopeCondition(scope, movies.libraryId)))
              .all()
          : [],
      );
    for (const m of movieRows) {
      if (seen.has(`m${m.id}`)) continue;
      seen.add(`m${m.id}`);
      out.push({ type: 'movie', id: m.id, tmdbId: m.tmdbId ?? 0, title: m.title, year: m.year, posterPath: m.posterPath, role: roleOf.get(`movie:${m.tmdbId}`) ?? localRole.get(`m${m.id}`) ?? null });
    }
    const showRows = this.db
      .select({ id: shows.id, tmdbId: shows.tmdbId, title: shows.title, year: shows.year, posterPath: shows.posterPath })
      .from(shows)
      .where(and(isNotNull(shows.tmdbId), inArray(shows.tmdbId, showIds.length ? showIds : [-1]), scopeCondition(scope, shows.libraryId)))
      .all()
      .concat(
        localShows.length
          ? this.db
              .select({ id: shows.id, tmdbId: shows.tmdbId, title: shows.title, year: shows.year, posterPath: shows.posterPath })
              .from(shows)
              .where(and(inArray(shows.id, localShows), scopeCondition(scope, shows.libraryId)))
              .all()
          : [],
      );
    for (const s of showRows) {
      if (seen.has(`s${s.id}`)) continue;
      seen.add(`s${s.id}`);
      out.push({ type: 'show', id: s.id, tmdbId: s.tmdbId ?? 0, title: s.title, year: s.year, posterPath: s.posterPath, role: roleOf.get(`tv:${s.tmdbId}`) ?? localRole.get(`s${s.id}`) ?? null });
    }
    return out.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  }
}
