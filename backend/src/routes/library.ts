import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, inArray, or, sql, type SQLWrapper } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireUser } from '../app.js';
import {
  credits,
  episodes,
  genres,
  libraries,
  mediaFiles,
  movieGenres,
  movies,
  people,
  seasons,
  showGenres,
  shows,
  subtitles,
  watchlist,
  watchProgress,
  continueDismissals,
} from '../db/schema.js';
import { ReplacementTracker } from '../services/replacements.js';
import { Catalog } from '../services/catalog.js';
import { localized } from '../services/localize.js';
import { moviePlaybackSegments, playbackSegments } from '../services/segments/store.js';
import { notFound, parseId } from '../http-error.js';
import { languageName } from '../services/parser.js';
import { SEARCH_KIND, ftsQuery, parseEpisodeCode } from '../services/search.js';
import { similarItems } from '../services/recommendations.js';
import { movieSuggestion } from '../services/suggestion.js';
import { listQuery, movieListWhere, movieRuntime, showListWhere } from '../services/list-filters.js';
import { visibleCollections } from '../services/collections.js';
import { assertEpisode, assertMovie, assertShow, canSee, scopeCondition } from '../services/access.js';
import { COMPLETION_THRESHOLD } from './user-data.js';
import { nextToAir, today, upcomingOf } from '../services/upcoming.js';
import { episodeStill, ownStillPath } from '../services/episode-stills.js';

type FileRow = typeof mediaFiles.$inferSelect;

function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function fileInfo(f: FileRow, externalSubs: Array<typeof subtitles.$inferSelect> = [], subtitleSource: FileRow = f) {
  return {
    id: f.id,
    fileName: path.basename(f.path),
    size: f.size,
    container: f.container,
    durationSec: f.durationSec,
    bitrate: f.bitrate,
    videoCodec: f.videoCodec,
    videoProfile: f.videoProfile,
    videoBitDepth: f.videoBitDepth,
    videoRange: f.videoRange,
    width: f.width,
    height: f.height,
    fps: f.fps,
    audioCodec: f.audioCodec,
    audioChannels: f.audioChannels,
    audioTracks: (f.audioTracks ?? []).map((a) => ({ ...a, languageName: a.language ? languageName(a.language) : null })),
    embeddedSubtitles: (subtitleSource.subtitleTracks ?? []).map((s) => ({ ...s, languageName: s.language ? languageName(s.language) : null })),
    externalSubtitles: externalSubs.map((s) => ({ id: s.id, language: s.language, label: s.label, format: s.format, forced: s.forced })),
    probeError: f.probeError,
  };
}

/** One Continue Watching entry (a movie, or one show via its current or next episode). */
export interface ContinueItem {
  type: 'movie' | 'episode';
  id: number;
  title: string;
  subtitle: string | null;
  imagePath: string | null;
  posterPath: string | null;
  showId: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeTitle: string | null;
  /** The next episode of a show (not started yet, or barely). */
  upNext: boolean;
  progress: { positionSec: number; durationSec: number } | null;
  /** 0–100. */
  percent: number;
  /** When it was last watched. */
  updatedAt: number;
}

export async function libraryRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const catalog = new Catalog(ctx.db);
  const replacements = new ReplacementTracker(ctx.db);
  const db = ctx.db;

  const scopeOf = (request: { user: { id: number; role: 'admin' | 'user' } | null }) => ctx.access.scope(request.user!);
  const inWatchlist = (userId: number, where: { movieId?: number; showId?: number }) =>
    Boolean(
      db
        .select({ id: watchlist.id })
        .from(watchlist)
        .where(and(eq(watchlist.userId, userId), where.movieId ? eq(watchlist.movieId, where.movieId) : eq(watchlist.showId, where.showId!)))
        .get(),
    );

  /** Collections (visible to this user) that contain the movie or show. */
  const collectionsOf = (request: { user: { id: number; role: 'admin' | 'user' } | null }, where: { movieId?: number; showId?: number }) =>
    visibleCollections(db, scopeOf(request), request.user!.role === 'admin')
      .filter((c) => c.members.some((m) => (where.movieId ? m.movieId === where.movieId : m.showId === where.showId)))
      .map((c) => ({ id: c.row.id, name: c.row.name, kind: c.row.kind }));

  const subsFor = (fileIds: number[]) =>
    fileIds.length ? db.select().from(subtitles).where(inArray(subtitles.mediaFileId, fileIds)).all() : [];

  /**
   * Continue Watching for one user: movies and episodes started but not finished, and the next
   * episode of shows whose latest watched episode is finished. One entry per movie or show, newest
   * first; items the user removed stay hidden until they are watched again. A handful of batched
   * queries, however many entries there are.
   */
  function continueWatching(userId: number, scope: ReturnType<typeof scopeOf>): ContinueItem[] {
    const inProgress = db
      .select()
      .from(watchProgress)
      .where(
        and(
          eq(watchProgress.userId, userId),
          sql`${watchProgress.positionSec} >= 30`,
          // Watched items played again appear too; a finished play never does.
          sql`(${watchProgress.durationSec} = 0 OR ${watchProgress.positionSec} < ${watchProgress.durationSec} * ${COMPLETION_THRESHOLD})`,
        ),
      )
      .orderBy(desc(watchProgress.updatedAt))
      .limit(40)
      .all();
    const latestCompletedPerShow = db
      .select({ showId: episodes.showId, episodeId: episodes.id, updatedAt: sql<number>`max(${watchProgress.updatedAt})` })
      .from(watchProgress)
      .innerJoin(episodes, eq(episodes.id, watchProgress.episodeId))
      .where(and(eq(watchProgress.userId, userId), eq(watchProgress.completed, true)))
      .groupBy(episodes.showId)
      .orderBy(desc(sql`max(${watchProgress.updatedAt})`))
      .limit(20)
      .all();

    const movieIds = inProgress.flatMap((p) => (p.movieId ? [p.movieId] : []));
    const movieRows = new Map(movieIds.length ? db.select().from(movies).where(inArray(movies.id, movieIds)).all().map((m) => [m.id, m]) : []);
    const loadEpisodes = (ids: number[]) =>
      new Map(ids.length ? db.select({ e: episodes, s: shows }).from(episodes).innerJoin(shows, eq(shows.id, episodes.showId)).where(inArray(episodes.id, ids)).all().map((r) => [r.e.id, r]) : []);
    const episodeRows = loadEpisodes(inProgress.flatMap((p) => (p.episodeId ? [p.episodeId] : [])));

    const percent = (p: { positionSec: number; durationSec: number } | null) => (p && p.durationSec > 0 ? Math.min(100, Math.round((p.positionSec / p.durationSec) * 100)) : 0);
    const episodeItem = (row: { e: typeof episodes.$inferSelect; s: typeof shows.$inferSelect }, progress: { positionSec: number; durationSec: number } | null, upNext: boolean, updatedAt: number): ContinueItem => ({
      type: 'episode',
      id: row.e.id,
      title: row.s.title,
      subtitle: `${upNext ? 'Next: ' : ''}S${row.e.seasonNumber} E${row.e.episodeNumber}${row.e.title ? ` · ${row.e.title}` : ''}`,
      imagePath: row.e.stillPath ?? row.s.backdropPath ?? episodeStill(db, row.e.id),
      posterPath: row.s.posterPath,
      showId: row.s.id,
      seasonNumber: row.e.seasonNumber,
      episodeNumber: row.e.episodeNumber,
      episodeTitle: row.e.title,
      upNext,
      progress,
      percent: percent(progress),
      updatedAt,
    });

    const cw: ContinueItem[] = [];
    const showsInProgress = new Set<number>();
    for (const p of inProgress) {
      const progress = { positionSec: p.positionSec, durationSec: p.durationSec };
      if (p.movieId) {
        const m = movieRows.get(p.movieId);
        if (m && canSee(scope, m.libraryId, m.minAge))
          cw.push({ type: 'movie', id: m.id, title: m.title, subtitle: m.year ? String(m.year) : null, imagePath: m.backdropPath, posterPath: m.posterPath, showId: null, seasonNumber: null, episodeNumber: null, episodeTitle: null, upNext: false, progress, percent: percent(progress), updatedAt: p.updatedAt });
      } else if (p.episodeId) {
        const row = episodeRows.get(p.episodeId);
        // One entry per show: its most recently watched episode.
        if (row && canSee(scope, row.s.libraryId, row.s.minAge) && !showsInProgress.has(row.s.id)) {
          showsInProgress.add(row.s.id);
          cw.push(episodeItem(row, progress, false, p.updatedAt));
        }
      }
    }

    // "Next up": the episode after the latest finished one, for shows not already listed.
    const nexts = latestCompletedPerShow
      .filter((c) => !showsInProgress.has(c.showId))
      .map((c) => ({ c, next: catalog.nextUnwatchedEpisode(userId, c.episodeId) }))
      .filter((x): x is { c: (typeof latestCompletedPerShow)[number]; next: NonNullable<ReturnType<typeof catalog.nextUnwatchedEpisode>> } => Boolean(x.next));
    const nextRows = loadEpisodes(nexts.map((x) => x.next.id));
    const nextProgress = new Map(
      nexts.length
        ? db.select().from(watchProgress).where(and(eq(watchProgress.userId, userId), inArray(watchProgress.episodeId, nexts.map((x) => x.next.id)))).all().map((w) => [w.episodeId!, w])
        : [],
    );
    for (const { c, next } of nexts) {
      const existing = nextProgress.get(next.id);
      const row = nextRows.get(next.id);
      if (existing?.completed || !row || !canSee(scope, row.s.libraryId, row.s.minAge) || showsInProgress.has(row.s.id)) continue;
      showsInProgress.add(row.s.id);
      cw.push(episodeItem(row, existing && existing.positionSec > 0 ? { positionSec: existing.positionSec, durationSec: existing.durationSec } : null, true, c.updatedAt));
    }

    // Items the user removed from Continue Watching stay hidden until they are watched again.
    const dismissed = new Map(
      db
        .select()
        .from(continueDismissals)
        .where(eq(continueDismissals.userId, userId))
        .all()
        .map((d) => [`${d.kind}:${d.itemId}`, d.at]),
    );
    return cw
      .filter((c) => {
        const at = dismissed.get(c.type === 'movie' ? `movie:${c.id}` : `show:${c.showId}`);
        return at === undefined || c.updatedAt > at;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // ------------------------------------------------------------------ home
  app.get('/api/home', { preHandler: requireUser }, async (request) => {
    const userId = request.user!.id;
    const scope = scopeOf(request);
    const movieVis = scopeCondition(scope, movies.libraryId);
    const showVis = scopeCondition(scope, shows.libraryId);

    const cw = continueWatching(userId, scope);

    const recentMovies = db.select().from(movies).where(movieVis).orderBy(desc(movies.addedAt)).limit(20).all();
    const recentShows = db.select().from(shows).where(showVis).orderBy(desc(shows.lastEpisodeAddedAt)).limit(20).all();
    const recentlyAdded = [...catalog.movieCards(userId, recentMovies), ...catalog.showCards(userId, recentShows)]
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 20);

    // Recently watched: completed items, newest first, one card per show.
    const watchedRows = db
      .select({ movieId: watchProgress.movieId, showId: episodes.showId })
      .from(watchProgress)
      .leftJoin(episodes, eq(episodes.id, watchProgress.episodeId))
      .where(and(eq(watchProgress.userId, userId), eq(watchProgress.completed, true)))
      .orderBy(desc(watchProgress.updatedAt))
      .limit(60)
      .all();
    const watchedMovieIds: number[] = [];
    const watchedShowIds: number[] = [];
    // Newest first across movies and shows together.
    const watchedOrder = new Map<string, number>();
    for (const w of watchedRows) {
      const key = w.movieId ? `movie:${w.movieId}` : w.showId ? `show:${w.showId}` : null;
      if (!key || watchedOrder.has(key)) continue;
      watchedOrder.set(key, watchedOrder.size);
      if (w.movieId) watchedMovieIds.push(w.movieId);
      else if (w.showId) watchedShowIds.push(w.showId);
    }
    const recentlyWatched = [
      ...catalog.movieCards(userId, watchedMovieIds.length ? db.select().from(movies).where(and(inArray(movies.id, watchedMovieIds), movieVis)).all() : []),
      ...catalog.showCards(userId, watchedShowIds.length ? db.select().from(shows).where(and(inArray(shows.id, watchedShowIds), showVis)).all() : []),
    ]
      .sort((a, b) => watchedOrder.get(`${a.type}:${a.id}`)! - watchedOrder.get(`${b.type}:${b.id}`)!)
      .slice(0, 20);

    const movieRow = db.select().from(movies).where(movieVis).orderBy(desc(movies.releaseDate), desc(movies.year)).limit(20).all();
    const showRow = db.select().from(shows).where(showVis).orderBy(desc(shows.rating)).limit(20).all();

    const favoritesSection = catalog.savedCards('favorites', userId, scope, 40);
    const watchlistSection = catalog.watchlistCards(userId, scope, 20);

    const hero = cw[0] ?? null;
    return {
      hero,
      continueWatching: cw.slice(0, 20),
      recentlyAdded,
      recentlyWatched,
      movies: catalog.movieCards(userId, movieRow),
      shows: catalog.showCards(userId, showRow),
      favorites: favoritesSection,
      watchlist: watchlistSection,
      counts: {
        movies: db.select({ n: count() }).from(movies).where(movieVis).get()!.n,
        shows: db.select({ n: count() }).from(shows).where(showVis).get()!.n,
        libraries: db.select({ n: count() }).from(libraries).where(scopeCondition(scope, libraries.id)).get()!.n,
      },
    };
  });

  const dismissBody = z.object({ type: z.enum(['movie', 'episode']), id: z.number().int().positive() });

  /** Removes a movie, or a show (via one of its episodes), from Continue Watching. */
  app.post('/api/home/continue/dismiss', { preHandler: requireUser }, async (request) => {
    const body = dismissBody.parse(request.body);
    const scope = scopeOf(request);
    const target = body.type === 'movie' ? { kind: 'movie' as const, itemId: assertMovie(db, scope, body.id).id } : { kind: 'show' as const, itemId: assertEpisode(db, scope, body.id).s.id };
    db.insert(continueDismissals)
      .values({ userId: request.user!.id, ...target, at: Date.now() })
      .onConflictDoUpdate({ target: [continueDismissals.userId, continueDismissals.kind, continueDismissals.itemId], set: { at: Date.now() } })
      .run();
    return { ok: true };
  });

  // ------------------------------------------------------------------ genres
  app.get<{ Querystring: { type?: string } }>('/api/genres', { preHandler: requireUser }, async (request) => {
    const scope = scopeOf(request);
    if (request.query.type === 'shows') {
      return db
        .select({ id: genres.id, name: genres.name, count: count() })
        .from(genres)
        .innerJoin(showGenres, eq(showGenres.genreId, genres.id))
        .innerJoin(shows, eq(shows.id, showGenres.showId))
        .where(scopeCondition(scope, shows.libraryId))
        .groupBy(genres.id)
        .orderBy(asc(genres.name))
        .all();
    }
    return db
      .select({ id: genres.id, name: genres.name, count: count() })
      .from(genres)
      .innerJoin(movieGenres, eq(movieGenres.genreId, genres.id))
      .innerJoin(movies, eq(movies.id, movieGenres.movieId))
      .where(scopeCondition(scope, movies.libraryId))
      .groupBy(genres.id)
      .orderBy(asc(genres.name))
      .all();
  });

  // ------------------------------------------------------------------ movies
  app.get('/api/movies', { preHandler: requireUser }, async (request) => {
    const q = listQuery.parse(request.query);
    const userId = request.user!.id;
    const where = movieListWhere(q, userId, scopeOf(request));
    const dir = q.order ?? (q.sort === 'title' ? 'asc' : 'desc');
    const o = dir === 'asc' ? asc : desc;
    // Missing values (no year, never watched, …) always sort last.
    const last = (col: SQLWrapper) => sql`${col} IS NULL`;
    const lastWatched = sql`(SELECT max(updated_at) FROM watch_progress WHERE user_id = ${userId} AND movie_id = ${movies.id})`;
    const runtime = movieRuntime;
    const orderBy = {
      title: [o(movies.sortTitle)],
      added: [o(movies.addedAt), asc(movies.sortTitle)],
      year: [last(movies.year), o(movies.year), asc(movies.sortTitle)],
      rating: [last(movies.rating), o(movies.rating), asc(movies.sortTitle)],
      release: [o(movies.releaseDate), o(movies.year), asc(movies.sortTitle)],
      watched: [last(lastWatched), o(lastWatched), asc(movies.sortTitle)],
      runtime: [last(runtime), o(runtime), asc(movies.sortTitle)],
    }[q.sort];
    const total = db.select({ n: count() }).from(movies).where(where).get()!.n;
    const rows = db
      .select()
      .from(movies)
      .where(where)
      .orderBy(...orderBy)
      .limit(q.limit)
      .offset((q.page - 1) * q.limit)
      .all();
    return { items: catalog.movieCards(userId, rows), total, page: q.page, pageSize: q.limit };
  });

  // ---- trailers: looked up at TMDB when a detail page asks (kept an hour; never stored with the item)
  app.get<{ Params: { id: string } }>('/api/movies/:id/trailer', { preHandler: requireUser }, async (request) => {
    const m = assertMovie(db, scopeOf(request), parseId(request.params.id));
    return ctx.trailers.get('movie', m.tmdbId);
  });
  app.get<{ Params: { id: string } }>('/api/shows/:id/trailer', { preHandler: requireUser }, async (request) => {
    const s = assertShow(db, scopeOf(request), parseId(request.params.id));
    return ctx.trailers.get('tv', s.tmdbId);
  });

  // ---- fresh metadata: a detail page asks for it after opening with what is stored. Fetched anew
  // at TMDB every time, unless the title was refreshed less than a minute ago.
  app.post<{ Params: { id: string } }>('/api/movies/:id/refresh', { preHandler: requireUser }, async (request) => {
    const m = assertMovie(db, scopeOf(request), parseId(request.params.id));
    return ctx.freshMetadata.refresh('movie', m.id);
  });
  app.post<{ Params: { id: string } }>('/api/shows/:id/refresh', { preHandler: requireUser }, async (request) => {
    const s = assertShow(db, scopeOf(request), parseId(request.params.id));
    return ctx.freshMetadata.refresh('show', s.id);
  });

  app.get<{ Params: { id: string } }>('/api/movies/:id', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const userId = request.user!.id;
    const m = assertMovie(db, scopeOf(request), id);
    const g = db
      .select({ id: genres.id, name: genres.name })
      .from(movieGenres)
      .innerJoin(genres, eq(genres.id, movieGenres.genreId))
      .where(eq(movieGenres.movieId, id))
      .all();
    const people_ = db
      .select({ id: people.id, tmdbId: people.tmdbId, name: people.name, profilePath: people.profilePath, kind: credits.kind, role: credits.role })
      .from(credits)
      .innerJoin(people, eq(people.id, credits.personId))
      .where(eq(credits.movieId, id))
      .orderBy(asc(credits.kind), asc(credits.sortOrder))
      .all();
    const files = db.select().from(mediaFiles).where(eq(mediaFiles.movieId, id)).orderBy(desc(mediaFiles.height), desc(mediaFiles.size)).all();
    const subs = subsFor(files.map((f) => f.id));
    const progress = catalog.movieProgress(userId, [id]).get(id) ?? null;
    const favorite = catalog.favoriteIds(userId).movies.has(id);
    const lib = db.select({ name: libraries.name }).from(libraries).where(eq(libraries.id, m.libraryId)).get();
    return {
      id: m.id,
      type: 'movie',
      // In the viewer's interface language when TMDB has it.
      ...(({ title, overview, tagline }) => ({ title: title ?? m.title, overview, tagline }))(localized(m, request.user!.language)),
      originalTitle: m.originalTitle,
      year: m.year,
      runtime: m.runtime ?? (files[0]?.durationSec ? Math.round(files[0].durationSec / 60) : null),
      releaseDate: m.releaseDate,
      rating: m.rating,
      voteCount: m.voteCount,
      // Age rating: the age it means (0 = all ages) and as TMDB gives it, with its country ("NL 12", "US R").
      minAge: m.minAge,
      certification: m.certification,
      director: m.director,
      posterPath: m.posterPath,
      backdropPath: m.backdropPath,
      tmdbId: m.tmdbId,
      imdbId: m.imdbId,
      libraryName: lib?.name ?? null,
      match: { status: m.matchStatus, confidence: m.matchConfidence, parsedTitle: m.parsedTitle, parsedYear: m.parsedYear },
      genres: g,
      cast: people_.filter((p) => p.kind === 'cast').map(({ kind: _k, ...p }) => p),
      crew: people_.filter((p) => p.kind === 'crew').map(({ kind: _k, ...p }) => p),
      files: files.map((f) => fileInfo(f, subs.filter((s) => s.mediaFileId === f.id))),
      progress,
      favorite,
      watchlist: inWatchlist(userId, { movieId: id }),
      collections: collectionsOf(request, { movieId: id }),
      /** Earlier files this movie had (upgrades), newest first. */
      replacements: replacements.history({ movieId: id }),
      // The detected credits, for "Skip credits" in the player.
      segments: moviePlaybackSegments(db, id),
    };
  });

  /** More Like This: deterministic recommendations from shared metadata. */
  app.get<{ Params: { id: string } }>('/api/movies/:id/similar', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const scope = scopeOf(request);
    assertMovie(db, scope, id);
    const ranked = similarItems(db, scope, 'movie', id);
    if (!ranked.length) return [];
    const order = new Map(ranked.map((r, i) => [r.id, i]));
    const rows = db.select().from(movies).where(inArray(movies.id, ranked.map((r) => r.id))).all().sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return catalog.movieCards(request.user!.id, rows);
  });

  /** Watch this too: the movie suggested on the card at the end of this one (or null). */
  app.get<{ Params: { id: string } }>('/api/movies/:id/suggestion', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const scope = scopeOf(request);
    assertMovie(db, scope, id);
    return { suggestion: movieSuggestion(db, scope, request.user!.id, id, request.user!.language) };
  });

  app.get<{ Params: { id: string } }>('/api/shows/:id/similar', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const scope = scopeOf(request);
    assertShow(db, scope, id);
    const ranked = similarItems(db, scope, 'show', id);
    if (!ranked.length) return [];
    const order = new Map(ranked.map((r, i) => [r.id, i]));
    const rows = db.select().from(shows).where(inArray(shows.id, ranked.map((r) => r.id))).all().sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return catalog.showCards(request.user!.id, rows);
  });

  // ------------------------------------------------------------------ shows
  app.get('/api/shows', { preHandler: requireUser }, async (request) => {
    const q = listQuery.parse(request.query);
    const userId = request.user!.id;
    const where = showListWhere(q, userId, scopeOf(request));
    const dir = q.order ?? (q.sort === 'title' ? 'asc' : 'desc');
    const o = dir === 'asc' ? asc : desc;
    const last = (col: SQLWrapper) => sql`${col} IS NULL`;
    const lastWatched = sql`(SELECT max(wp.updated_at) FROM watch_progress wp JOIN episodes e ON e.id = wp.episode_id WHERE wp.user_id = ${userId} AND e.show_id = ${shows.id})`;
    const runtime = sql`(SELECT avg(runtime) FROM episodes e WHERE e.show_id = ${shows.id})`;
    const orderBy = {
      title: [o(shows.sortTitle)],
      added: [o(shows.lastEpisodeAddedAt), asc(shows.sortTitle)],
      year: [last(shows.year), o(shows.year), asc(shows.sortTitle)],
      rating: [last(shows.rating), o(shows.rating), asc(shows.sortTitle)],
      release: [o(shows.firstAirDate), asc(shows.sortTitle)],
      watched: [last(lastWatched), o(lastWatched), asc(shows.sortTitle)],
      runtime: [last(runtime), o(runtime), asc(shows.sortTitle)],
    }[q.sort];
    const total = db.select({ n: count() }).from(shows).where(where).get()!.n;
    const rows = db
      .select()
      .from(shows)
      .where(where)
      .orderBy(...orderBy)
      .limit(q.limit)
      .offset((q.page - 1) * q.limit)
      .all();
    return { items: catalog.showCards(userId, rows), total, page: q.page, pageSize: q.limit };
  });

  app.get<{ Params: { id: string } }>('/api/shows/:id', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const userId = request.user!.id;
    const s = assertShow(db, scopeOf(request), id);
    const g = db
      .select({ id: genres.id, name: genres.name })
      .from(showGenres)
      .innerJoin(genres, eq(genres.id, showGenres.genreId))
      .where(eq(showGenres.showId, id))
      .all();
    const people_ = db
      .select({ id: people.id, tmdbId: people.tmdbId, name: people.name, profilePath: people.profilePath, kind: credits.kind, role: credits.role })
      .from(credits)
      .innerJoin(people, eq(people.id, credits.personId))
      .where(eq(credits.showId, id))
      .orderBy(asc(credits.kind), asc(credits.sortOrder))
      .all();
    const seasonRows = db.select().from(seasons).where(eq(seasons.showId, id)).orderBy(asc(seasons.seasonNumber)).all();
    const eps = db
      .select({ id: episodes.id, seasonId: episodes.seasonId, seasonNumber: episodes.seasonNumber, episodeNumber: episodes.episodeNumber, title: episodes.title, stillPath: episodes.stillPath })
      .from(episodes)
      .where(eq(episodes.showId, id))
      .orderBy(asc(episodes.seasonNumber), asc(episodes.episodeNumber))
      .all();
    const progress = catalog.episodeProgress(userId, eps.map((e) => e.id));
    // Up next: first in-progress episode, otherwise the first unwatched one after the last watched.
    const regular = eps.filter((e) => e.seasonNumber > 0);
    const ordered = regular.length ? regular : eps;
    let upNext = ordered.find((e) => {
      const p = progress.get(e.id);
      // Started (or, when already watched, being watched again) and not finished.
      return p && p.positionSec >= 30 && (!p.completed || p.durationSec === 0 || p.positionSec < p.durationSec * COMPLETION_THRESHOLD);
    });
    if (!upNext) {
      let lastWatchedIdx = -1;
      ordered.forEach((e, i) => {
        if (progress.get(e.id)?.completed) lastWatchedIdx = i;
      });
      upNext = ordered[lastWatchedIdx + 1] ?? ordered[0];
    }
    const favorite = catalog.favoriteIds(userId).shows.has(id);
    const pct = (watched: number, total: number) => (total ? Math.round((watched / total) * 100) : 0);
    const watchedCount = eps.filter((e) => progress.get(e.id)?.completed).length;
    // What TMDB has that is not here (yet): counted per season, and seasons that are only announced.
    const upcoming = upcomingOf(db, id, request.user!.language);
    // Seasons in order, specials last; a season without episodes (nothing on disk) is left out, unless
    // TMDB lists episodes for it (a new season): then it is there without anything to play.
    const localList = seasonRows
      .map((se) => {
        const inSeason = eps.filter((e) => e.seasonId === se.id);
        const seasonWatched = inSeason.filter((e) => progress.get(e.id)?.completed).length;
        const missing = upcoming.filter((u) => u.seasonNumber === se.seasonNumber).length;
        return {
          id: se.id as number | null,
          announced: false,
          missingCount: missing,
          totalCount: inSeason.length + missing,
          seasonNumber: se.seasonNumber,
          name: se.name ?? (se.seasonNumber === 0 ? 'Specials' : `Season ${se.seasonNumber}`),
          overview: localized(se, request.user!.language).overview,
          airDate: se.airDate,
          posterPath: se.posterPath,
          episodeCount: inSeason.length,
          watchedCount: seasonWatched,
          percentWatched: pct(seasonWatched, inSeason.length),
        };
      })
      .filter((se) => se.episodeCount > 0);
    const announced = [...new Set(upcoming.map((u) => u.seasonNumber))]
      .filter((n) => !localList.some((se) => se.seasonNumber === n))
      .map((n) => {
        const inSeason = upcoming.filter((u) => u.seasonNumber === n);
        const dates = inSeason.map((u) => u.airDate).filter((d): d is string => Boolean(d)).sort();
        return {
          id: null as number | null,
          announced: true,
          missingCount: inSeason.length,
          totalCount: inSeason.length,
          seasonNumber: n,
          name: `Season ${n}`,
          overview: null as string | null,
          airDate: dates[0] ?? null,
          posterPath: null as string | null,
          episodeCount: 0,
          watchedCount: 0,
          percentWatched: 0,
        };
      });
    const seasonList = [...localList, ...announced]
      .sort((a, b) => (a.seasonNumber === 0 ? 1 : 0) - (b.seasonNumber === 0 ? 1 : 0) || a.seasonNumber - b.seasonNumber);
    const upNextDuration = upNext ? db.select({ d: mediaFiles.durationSec }).from(mediaFiles).where(eq(mediaFiles.episodeId, upNext.id)).orderBy(desc(mediaFiles.height)).get()?.d ?? null : null;
    return {
      id: s.id,
      type: 'show',
      title: localized(s, request.user!.language).title ?? s.title,
      originalTitle: s.originalTitle,
      year: s.year,
      overview: localized(s, request.user!.language).overview,
      firstAirDate: s.firstAirDate,
      status: s.status,
      nextAirDate: s.nextAirDate,
      // The next episode to air with its number and title (from TMDB), when it is known.
      nextEpisode: (() => {
        const n = nextToAir(upcoming, today());
        return n ? { seasonNumber: n.seasonNumber, episodeNumber: n.episodeNumber, title: n.title, airDate: n.airDate } : null;
      })(),
      network: s.network,
      rating: s.rating,
      minAge: s.minAge,
      certification: s.certification,
      posterPath: s.posterPath,
      backdropPath: s.backdropPath,
      tmdbId: s.tmdbId,
      imdbId: s.imdbId,
      match: { status: s.matchStatus, confidence: s.matchConfidence, parsedTitle: s.parsedTitle, parsedYear: s.parsedYear },
      genres: g,
      cast: people_.filter((p) => p.kind === 'cast').map(({ kind: _k, ...p }) => p),
      crew: people_.filter((p) => p.kind === 'crew').map(({ kind: _k, ...p }) => p),
      seasons: seasonList,
      episodeCount: eps.length,
      watchedCount,
      percentWatched: pct(watchedCount, eps.length),
      upNext: upNext
        ? { id: upNext.id, seasonNumber: upNext.seasonNumber, episodeNumber: upNext.episodeNumber, title: upNext.title, stillPath: upNext.stillPath ?? episodeStill(db, upNext.id), durationSec: upNextDuration, progress: progress.get(upNext.id) ?? null }
        : null,
      favorite,
      watchlist: inWatchlist(userId, { showId: id }),
      collections: collectionsOf(request, { showId: id }),
    };
  });

  app.get<{ Params: { id: string; season: string } }>('/api/shows/:id/seasons/:season', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const n = Number(request.params.season);
    if (!Number.isInteger(n) || n < 0) throw notFound('Season');
    const userId = request.user!.id;
    assertShow(db, scopeOf(request), id);
    const season = db
      .select()
      .from(seasons)
      .where(and(eq(seasons.showId, id), eq(seasons.seasonNumber, n)))
      .get();
    const upcoming = upcomingOf(db, id, request.user!.language, n);
    if (!season) {
      // A season that is only announced (or aired and not fetched): its episodes from TMDB, nothing to play.
      if (!upcoming.length) throw notFound('Season');
      return { id: null, seasonNumber: n, name: `Season ${n}`, overview: null, posterPath: null, episodes: [], upcoming };
    }
    const eps = db.select().from(episodes).where(eq(episodes.seasonId, season.id)).orderBy(asc(episodes.episodeNumber)).all();
    const progress = catalog.episodeProgress(userId, eps.map((e) => e.id));
    const files = eps.length
      ? db
          .select({ id: mediaFiles.id, episodeId: mediaFiles.episodeId, durationSec: mediaFiles.durationSec, width: mediaFiles.width, height: mediaFiles.height, size: mediaFiles.size, mtimeMs: mediaFiles.mtimeMs, probeError: mediaFiles.probeError, videoCodec: mediaFiles.videoCodec })
          .from(mediaFiles)
          .where(inArray(mediaFiles.episodeId, eps.map((e) => e.id)))
          .orderBy(desc(mediaFiles.height), desc(mediaFiles.size))
          .all()
      : [];
    return {
      id: season.id,
      seasonNumber: season.seasonNumber,
      name: season.name,
      overview: localized(season, request.user!.language).overview,
      posterPath: season.posterPath,
      upcoming,
      episodes: eps.map((e) => {
        const f = files.find((x) => x.episodeId === e.id);
        return {
          id: e.id,
          seasonNumber: e.seasonNumber,
          episodeNumber: e.episodeNumber,
          title: localized(e, request.user!.language).title,
          overview: localized(e, request.user!.language).overview,
          airDate: e.airDate,
          runtime: e.runtime ?? (f?.durationSec ? Math.round(f.durationSec / 60) : null),
          rating: e.rating,
          // TMDB has no still of it: a picture from the episode itself.
          stillPath: e.stillPath ?? ownStillPath(files.filter((x) => x.episodeId === e.id)),
          fileId: f?.id ?? null,
          files: files.filter((x) => x.episodeId === e.id).map((x) => ({ id: x.id, height: x.height, size: x.size })),
          durationSec: f?.durationSec ?? null,
          width: f?.width ?? null,
          height: f?.height ?? null,
          progress: progress.get(e.id) ?? null,
          // Every file of the episode is empty or damaged: nothing can play it (the page says so instead of Play).
          unreadable: files.some((x) => x.episodeId === e.id) && files.filter((x) => x.episodeId === e.id).every((x) => Boolean(x.probeError) && !x.videoCodec),
        };
      }),
    };
  });

  // Where Sonarr is with the episodes of a season that are not here (when Sonarr is connected and has
  // the show): fetching with how far, looking for it, or not following it. Empty otherwise.
  app.get<{ Params: { id: string; season: string } }>('/api/shows/:id/seasons/:season/fetching', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const n = Number(request.params.season);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) throw notFound('Season');
    const show = assertShow(db, scopeOf(request), id);
    const missing = upcomingOf(db, id, null, n).map((u) => u.episodeNumber);
    if (!missing.length || !ctx.arr.configured('sonarr') || (!show.tmdbId && !show.tvdbId)) return { episodes: [] };
    try {
      const series = (await ctx.arr.cachedList('sonarr')).find((i) => (show.tvdbId && i.tvdbId === show.tvdbId) || (show.tmdbId && i.tmdbId === show.tmdbId));
      if (!series) return { episodes: [] };
      const states = await ctx.arr.episodeStates(series, n);
      return { episodes: missing.filter((e) => states.has(e)).map((e) => ({ episodeNumber: e, ...states.get(e)! })) };
    } catch {
      // Sonarr unreachable: the page just shows the dates.
      return { episodes: [] };
    }
  });

  app.get<{ Params: { id: string } }>('/api/episodes/:id', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const userId = request.user!.id;
    const row = assertEpisode(db, scopeOf(request), id);
    const files = db.select().from(mediaFiles).where(eq(mediaFiles.episodeId, id)).orderBy(desc(mediaFiles.height)).all();
    const subs = subsFor(files.map((f) => f.id));
    const next = catalog.nextEpisode(id);
    const prev = catalog.previousEpisode(id);
    return {
      id: row.e.id,
      type: 'episode',
      showId: row.s.id,
      showTitle: localized(row.s, request.user!.language).title ?? row.s.title,
      showPosterPath: row.s.posterPath,
      showBackdropPath: row.s.backdropPath,
      seasonNumber: row.e.seasonNumber,
      episodeNumber: row.e.episodeNumber,
      title: localized(row.e, request.user!.language).title,
      overview: localized(row.e, request.user!.language).overview,
      airDate: row.e.airDate,
      runtime: row.e.runtime,
      rating: row.e.rating,
      stillPath: row.e.stillPath,
      files: files.map((f) => fileInfo(f, subs.filter((s) => s.mediaFileId === f.id))),
      progress: catalog.episodeProgress(userId, [id]).get(id) ?? null,
      // With enough to show on the "Next episode" card: what it is about and how long it is.
      next: next
        ? {
            id: next.id,
            seasonNumber: next.seasonNumber,
            episodeNumber: next.episodeNumber,
            title: localized(next, request.user!.language).title,
            stillPath: next.stillPath ?? episodeStill(db, next.id),
            overview: localized(next, request.user!.language).overview,
            runtime: next.runtime,
            durationSec: db.select({ d: mediaFiles.durationSec }).from(mediaFiles).where(eq(mediaFiles.episodeId, next.id)).orderBy(desc(mediaFiles.height)).limit(1).get()?.d ?? null,
          }
        : null,
      previous: prev ? { id: prev.id, seasonNumber: prev.seasonNumber, episodeNumber: prev.episodeNumber, title: prev.title } : null,
      replacements: replacements.history({ episodeId: id }),
      // Detected (or manually set) intro and credits, for the skip buttons.
      segments: playbackSegments(db, id),
    };
  });

  // ------------------------------------------------------------------ search
  // Full-text search (SQLite FTS5, see migration 0008): prefix matching per word, ranked by bm25
  // with the title weighted above alternative titles. One index lookup instead of LIKE scans.
  const ftsMatch = db.$client.prepare<[string], { rowid: number; rank: number }>(
    'SELECT rowid, bm25(search_index, 10.0, 1.0) AS rank FROM search_index WHERE search_index MATCH ? ORDER BY rank LIMIT 400',
  );

  app.get<{ Querystring: { q?: string } }>('/api/search', { preHandler: requireUser }, async (request) => {
    const q = (request.query.q ?? '').trim().slice(0, 100);
    const userId = request.user!.id;
    // "reacher s02e04": the code picks the episode, the rest is searched as usual.
    const code = parseEpisodeCode(q);
    const text = code ? code.rest : q;
    const fts = ftsQuery(text);
    if (!q || (!fts && !code)) return { query: q, movies: [], shows: [], episodes: [] };
    const scope = scopeOf(request);

    const rank = new Map<string, number>();
    const ids: Record<'movie' | 'show' | 'episode', number[]> = { movie: [], show: [], episode: [] };
    const matches = fts ? ftsMatch.all(fts) : [];
    // Nothing starts with these words: fall back to a substring match on titles ("stellar" →
    // Interstellar). Only for 3+ characters, and only then, so typing stays cheap.
    if (fts && !matches.length && text.length >= 3) {
      const pattern = `%${escapeLike(text)}%`;
      const likeTitle = (col: SQLWrapper) => sql`${col} LIKE ${pattern} ESCAPE '\\'`;
      for (const r of db.select({ id: movies.id }).from(movies).where(or(likeTitle(movies.title), likeTitle(movies.originalTitle))).limit(60).all()) matches.push({ rowid: r.id * 4 + SEARCH_KIND.movie, rank: 0 });
      for (const r of db.select({ id: shows.id }).from(shows).where(or(likeTitle(shows.title), likeTitle(shows.originalTitle))).limit(60).all()) matches.push({ rowid: r.id * 4 + SEARCH_KIND.show, rank: 0 });
      for (const r of db.select({ id: episodes.id }).from(episodes).where(likeTitle(episodes.title)).limit(60).all()) matches.push({ rowid: r.id * 4 + SEARCH_KIND.episode, rank: 0 });
    }
    for (const m of matches) {
      const kind = m.rowid % 4 === SEARCH_KIND.movie ? 'movie' : m.rowid % 4 === SEARCH_KIND.show ? 'show' : 'episode';
      const id = Math.floor(m.rowid / 4);
      ids[kind].push(id);
      rank.set(`${kind}:${id}`, m.rank);
    }
    // Titles that start with the query come first, then bm25 relevance.
    const plain = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const lower = plain(text);
    const byRank = (kind: string) => (a: { id: number; title: string | null }, b: { id: number; title: string | null }) => {
      const pa = plain(a.title ?? '').startsWith(lower) ? 0 : 1;
      const pb = plain(b.title ?? '').startsWith(lower) ? 0 : 1;
      return pa - pb || rank.get(`${kind}:${a.id}`)! - rank.get(`${kind}:${b.id}`)!;
    };

    const movieRows = ids.movie.length
      ? db.select().from(movies).where(and(inArray(movies.id, ids.movie), scopeCondition(scope, movies.libraryId))).all().sort(byRank('movie')).slice(0, 30)
      : [];
    const showRows = ids.show.length
      ? db.select().from(shows).where(and(inArray(shows.id, ids.show), scopeCondition(scope, shows.libraryId))).all().sort(byRank('show')).slice(0, 30)
      : [];
    const epRows = ids.episode.length
      ? db
          .select({ e: episodes, showTitle: shows.title, showBackdrop: shows.backdropPath })
          .from(episodes)
          .innerJoin(shows, eq(shows.id, episodes.showId))
          .where(and(inArray(episodes.id, ids.episode), scopeCondition(scope, shows.libraryId)))
          .all()
          .sort((a, b) => byRank('episode')({ id: a.e.id, title: a.e.title }, { id: b.e.id, title: b.e.title }))
          .slice(0, 30)
      : [];
    // Episodes named by their code come first: in the shows the rest of the query found, or in
    // any show when only a code was typed.
    if (code && (!fts || ids.show.length)) {
      const codeRows = db
        .select({ e: episodes, showTitle: shows.title, showBackdrop: shows.backdropPath })
        .from(episodes)
        .innerJoin(shows, eq(shows.id, episodes.showId))
        .where(
          and(
            eq(episodes.seasonNumber, code.season),
            code.episode !== null ? eq(episodes.episodeNumber, code.episode) : undefined,
            fts ? inArray(episodes.showId, ids.show) : undefined,
            scopeCondition(scope, shows.libraryId),
          ),
        )
        .orderBy(asc(shows.sortTitle), asc(episodes.episodeNumber))
        .limit(30)
        .all();
      const seen = new Set(codeRows.map((r) => r.e.id));
      epRows.splice(0, epRows.length, ...codeRows, ...epRows.filter((r) => !seen.has(r.e.id)));
      epRows.splice(30);
    }
    const epProgress = catalog.episodeProgress(userId, epRows.map((r) => r.e.id));
    return {
      query: q,
      movies: catalog.movieCards(userId, movieRows),
      shows: catalog.showCards(userId, showRows),
      episodes: epRows.map((r) => ({
        id: r.e.id,
        showId: r.e.showId,
        showTitle: r.showTitle,
        seasonNumber: r.e.seasonNumber,
        episodeNumber: r.e.episodeNumber,
        title: r.e.title,
        stillPath: r.e.stillPath ?? r.showBackdrop ?? episodeStill(db, r.e.id),
        progress: epProgress.get(r.e.id) ?? null,
      })),
    };
  });
}
