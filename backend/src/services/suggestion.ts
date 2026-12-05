import { and, asc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { collectionItems, collections, mediaFiles, movies, watchProgress } from '../db/schema.js';
import { scopeCondition, type LibraryScope } from './access.js';
import { localized } from './localize.js';
import { similarItems } from './recommendations.js';

/** What the card at the end of a movie shows. */
export interface MovieSuggestion {
  id: number;
  title: string;
  year: number | null;
  /** Minutes: the metadata, else the file. */
  runtime: number | null;
  overview: string | null;
  backdropPath: string | null;
  posterPath: string | null;
  /** Why it is suggested: the next part of the same collection, or a similar movie. */
  reason: 'collection' | 'similar';
}

/**
 * The movie suggested at the end of a movie ("Watch this too"): the next part of a TMDB collection
 * it belongs to, else the most similar movie, always one the viewer may see (library access, a kids
 * profile's age) and has not watched yet. Null when there is none.
 */
export function movieSuggestion(db: DB, scope: LibraryScope, userId: number, movieId: number, language: string | null | undefined): MovieSuggestion | null {
  const current = db.select({ year: movies.year, releaseDate: movies.releaseDate }).from(movies).where(eq(movies.id, movieId)).get();
  if (!current) return null;
  const watched = (ids: number[]) =>
    ids.length
      ? new Set(db.select({ id: watchProgress.movieId }).from(watchProgress).where(and(eq(watchProgress.userId, userId), inArray(watchProgress.movieId, ids), eq(watchProgress.completed, true))).all().map((r) => r.id!))
      : new Set<number>();
  const visible = (ids: number[]) =>
    ids.length
      ? new Map(db.select().from(movies).where(and(inArray(movies.id, ids), scopeCondition(scope, movies.libraryId))).all().map((m) => [m.id, m]))
      : new Map<number, typeof movies.$inferSelect>();

  // 1. The next part: later movies of the same TMDB collection, the earliest first.
  const inCollections = db
    .select({ id: collectionItems.movieId })
    .from(collectionItems)
    .innerJoin(collections, eq(collections.id, collectionItems.collectionId))
    .where(and(eq(collections.kind, 'auto'), isNotNull(collectionItems.movieId), ne(collectionItems.movieId, movieId), inArray(collectionItems.collectionId, db.select({ c: collectionItems.collectionId }).from(collectionItems).where(eq(collectionItems.movieId, movieId)))))
    .orderBy(asc(collectionItems.movieId))
    .all()
    .map((r) => r.id!);
  const order = (m: typeof movies.$inferSelect) => m.releaseDate ?? (m.year !== null ? String(m.year) : '9999');
  const now = current.releaseDate ?? (current.year !== null ? String(current.year) : null);
  if (now && inCollections.length) {
    const rows = visible(inCollections);
    const seen = watched([...rows.keys()]);
    const next = [...rows.values()].filter((m) => order(m) > now && !seen.has(m.id)).sort((a, b) => order(a).localeCompare(order(b)))[0];
    if (next) return card(db, next, 'collection', language);
  }

  // 2. The most similar movie not watched yet.
  const ranked = similarItems(db, scope, 'movie', movieId, 24).map((r) => r.id);
  const rows = visible(ranked);
  const seen = watched(ranked);
  const pick = ranked.find((id) => rows.has(id) && !seen.has(id));
  return pick ? card(db, rows.get(pick)!, 'similar', language) : null;
}

function card(db: DB, m: typeof movies.$inferSelect, reason: MovieSuggestion['reason'], language: string | null | undefined): MovieSuggestion {
  const text = localized(m, language);
  const file = db.select({ d: mediaFiles.durationSec }).from(mediaFiles).where(eq(mediaFiles.movieId, m.id)).all().reduce((max, f) => Math.max(max, f.d ?? 0), 0);
  return {
    id: m.id,
    title: text.title ?? m.title,
    year: m.year,
    runtime: m.runtime ?? (file > 0 ? Math.round(file / 60) : null),
    overview: text.overview,
    backdropPath: m.backdropPath,
    posterPath: m.posterPath,
    reason,
  };
}
