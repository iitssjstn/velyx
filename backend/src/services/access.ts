import { and, eq, inArray, isNotNull, lte, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { episodes, libraries, mediaFiles, movies, shows, userLibraries, users } from '../db/schema.js';
import { accountOf, type SessionUser } from '../auth/sessions.js';
import { notFound } from '../http-error.js';

/**
 * The libraries a user may see. `all` is true for admins and for users without restrictions;
 * otherwise `ids` lists the allowed libraries (possibly none).
 */
export interface LibraryScope {
  all: boolean;
  ids: Set<number>;
  /** A kids profile: only titles rated for this age or younger (unrated titles are hidden too). */
  maxAge?: number | null;
}

export class LibraryAccess {
  constructor(private readonly db: DB) {}

  /** The libraries come from the account; a kids profile of it adds its age limit. */
  scope(user: Pick<SessionUser, 'id' | 'role'> & Partial<Pick<SessionUser, 'accountId' | 'maxAge'>>): LibraryScope {
    const maxAge = user.maxAge ?? null;
    if (user.role === 'admin') return { all: true, ids: new Set(), maxAge };
    const account = accountOf(user);
    const u = this.db.select({ all: users.allLibraries }).from(users).where(eq(users.id, account)).get();
    if (!u || u.all) return { all: true, ids: new Set(), maxAge };
    const rows = this.db.select({ id: userLibraries.libraryId }).from(userLibraries).where(eq(userLibraries.userId, account)).all();
    return { all: false, ids: new Set(rows.map((r) => r.id)), maxAge };
  }

  /** Library ids the admin has granted this user, or null for "all libraries". */
  grantedIds(userId: number): number[] | null {
    const u = this.db.select({ all: users.allLibraries }).from(users).where(eq(users.id, userId)).get();
    if (!u || u.all) return null;
    return this.db
      .select({ id: userLibraries.libraryId })
      .from(userLibraries)
      .where(eq(userLibraries.userId, userId))
      .all()
      .map((r) => r.id);
  }

  /** Replaces the user's library grants. `null` gives access to every library, including future ones. */
  setGrants(userId: number, libraryIds: number[] | null): void {
    this.db.transaction((tx) => {
      tx.delete(userLibraries).where(eq(userLibraries.userId, userId)).run();
      tx.update(users).set({ allLibraries: libraryIds === null }).where(eq(users.id, userId)).run();
      if (libraryIds?.length) {
        const existing = tx.select({ id: libraries.id }).from(libraries).where(inArray(libraries.id, libraryIds)).all();
        if (existing.length) tx.insert(userLibraries).values(existing.map((l) => ({ userId, libraryId: l.id }))).run();
      }
    });
  }
}

/** SQL condition limiting `libraryColumn` to the scope, or undefined when everything is visible. */
export function scopeCondition(scope: LibraryScope, libraryColumn: SQLWrapper): SQL | undefined {
  const libs = scope.all ? undefined : scope.ids.size ? inArray(libraryColumn as typeof movies.libraryId, [...scope.ids]) : sql`0`;
  // The age limit of a kids profile goes with the title: the column says which table this is.
  const age = scope.maxAge == null ? undefined : libraryColumn === movies.libraryId ? movies.minAge : libraryColumn === shows.libraryId ? shows.minAge : undefined;
  if (!age) return libs;
  return and(libs, isNotNull(age), lte(age, scope.maxAge!));
}

/** Whether a title rated for `minAge` suits the scope (a kids profile hides unrated titles). */
export function ageAllows(scope: LibraryScope, minAge: number | null | undefined): boolean {
  return scope.maxAge == null || (minAge != null && minAge <= scope.maxAge);
}

/**
 * The library may be seen, and the title suits the age limit. Without `minAge` (not known here) a
 * kids profile sees nothing: callers that can be reached by one pass the title's rating.
 */
export function canSee(scope: LibraryScope, libraryId: number, minAge?: number | null): boolean {
  if (!(scope.all || scope.ids.has(libraryId))) return false;
  return minAge === undefined ? scope.maxAge == null : ageAllows(scope, minAge);
}

/** The rating of what a media file is (its movie, or the show of its episode). */
export function fileMinAge(db: DB, fileId: number): number | null {
  const f = db.select({ movieId: mediaFiles.movieId, episodeId: mediaFiles.episodeId }).from(mediaFiles).where(eq(mediaFiles.id, fileId)).get();
  if (f?.movieId) return db.select({ a: movies.minAge }).from(movies).where(eq(movies.id, f.movieId)).get()?.a ?? null;
  if (f?.episodeId)
    return db.select({ a: shows.minAge }).from(episodes).innerJoin(shows, eq(shows.id, episodes.showId)).where(eq(episodes.id, f.episodeId)).get()?.a ?? null;
  return null;
}

/** canSee for a media file: its library, and for a kids profile the rating of its title. */
export function canSeeFile(db: DB, scope: LibraryScope, libraryId: number, fileId: number): boolean {
  return canSee(scope, libraryId, scope.maxAge == null ? null : fileMinAge(db, fileId));
}

/** Helpers that 404 when an item is missing or outside the user's libraries (never reveal that it exists). */
export function assertMovie(db: DB, scope: LibraryScope, id: number) {
  const m = db.select().from(movies).where(eq(movies.id, id)).get();
  if (!m || !canSee(scope, m.libraryId, m.minAge)) throw notFound('Movie');
  return m;
}

export function assertShow(db: DB, scope: LibraryScope, id: number) {
  const s = db.select().from(shows).where(eq(shows.id, id)).get();
  if (!s || !canSee(scope, s.libraryId, s.minAge)) throw notFound('Show');
  return s;
}

export function assertEpisode(db: DB, scope: LibraryScope, id: number) {
  const row = db.select({ e: episodes, s: shows }).from(episodes).innerJoin(shows, eq(shows.id, episodes.showId)).where(eq(episodes.id, id)).get();
  if (!row || !canSee(scope, row.s.libraryId, row.s.minAge)) throw notFound('Episode');
  return row;
}
