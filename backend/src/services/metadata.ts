import { and, eq, inArray, isNotNull, isNull, lt, ne, notExists, notInArray, or, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { collectionItems, collections, credits, episodes, genres, mediaFiles, movieGenres, movies, people, seasons, showGenres, shows, upcomingEpisodes } from '../db/schema.js';
import { createLogger } from '../logger.js';
import { pickBest, rankCandidates, type ScoredCandidate } from './matcher.js';
import { sortTitle } from './parser.js';
import type { ImageCache } from './images.js';
import { fromTmdb, mergeTranslations, parseTranslations, UI_LANGUAGES, uiLanguageOf, type Translations } from './localize.js';
import { pickRating } from './ratings.js';
import { TmdbClient, TmdbError, yearOf, type TmdbCast, type TmdbCrew, type TmdbGenre, type TmdbMovieDetails, type TmdbSeasonDetails, type TmdbTvDetails } from './tmdb.js';

const log = createLogger('metadata');
const MAX_CAST = 20;

export type MatchResult = 'matched' | 'unmatched' | 'skipped' | 'failed';

export class MetadataService {
  constructor(
    private readonly db: DB,
    private readonly tmdb: TmdbClient,
    private readonly images: ImageCache,
  ) {}

  get enabled(): boolean {
    return this.tmdb.configured;
  }

  // ---------------------------------------------------------------- search

  async searchMovieCandidates(title: string, year: number | null): Promise<ScoredCandidate[]> {
    let results = await this.tmdb.searchMovies(title, year);
    if (results.length === 0 && year) results = await this.tmdb.searchMovies(title, null);
    return rankCandidates({ title, year }, results);
  }

  async searchShowCandidates(title: string, year: number | null): Promise<ScoredCandidate[]> {
    let results = await this.tmdb.searchShows(title, year);
    if (results.length === 0 && year) results = await this.tmdb.searchShows(title, null);
    return rankCandidates({ title, year }, results);
  }

  // ---------------------------------------------------------------- movies

  /** Automatically matches a movie. With `force` an existing match is re-fetched (metadata refresh). */
  async matchMovie(movieId: number, force = false): Promise<MatchResult> {
    if (!this.enabled) return 'skipped';
    const movie = this.db.select().from(movies).where(eq(movies.id, movieId)).get();
    if (!movie) return 'skipped';
    try {
      if (movie.tmdbId && (force || movie.matchStatus === 'pending' || movie.matchStatus === 'manual' || movie.matchStatus === 'matched')) {
        await this.applyMovie(movieId, movie.tmdbId, movie.matchStatus === 'manual' ? 'manual' : 'matched', movie.matchConfidence ?? 1);
        return 'matched';
      }
      const ranked = await this.searchMovieCandidates(movie.parsedTitle, movie.parsedYear);
      const best = pickBest(ranked);
      if (!best) {
        this.db
          .update(movies)
          .set({ matchStatus: 'unmatched', matchConfidence: ranked[0]?.confidence ?? 0, metadataUpdatedAt: Date.now() })
          .where(eq(movies.id, movieId))
          .run();
        log.info(`No confident match for movie "${movie.parsedTitle}" (${movie.parsedYear ?? 'no year'}) — needs review`);
        return 'unmatched';
      }
      await this.applyMovie(movieId, best.id, 'matched', best.confidence);
      return 'matched';
    } catch (err) {
      log.warn(`Metadata lookup failed for movie "${movie.parsedTitle}"`, err);
      if (err instanceof TmdbError && err.status === 404 && movie.tmdbId) {
        this.db.update(movies).set({ tmdbId: null, matchStatus: 'pending' }).where(eq(movies.id, movieId)).run();
      }
      return 'failed';
    }
  }

  /** Fetches TMDB details for a movie and stores them. Returns the id of the movie row that holds the data. */
  async applyMovie(movieId: number, tmdbId: number, status: 'matched' | 'manual', confidence: number): Promise<number> {
    const d = await this.tmdb.movie(tmdbId);
    const current = this.db.select().from(movies).where(eq(movies.id, movieId)).get();
    if (!current) return movieId;

    // Another item in the same library already represents this TMDB movie → merge (duplicate files become versions).
    const twin = this.db
      .select({ id: movies.id })
      .from(movies)
      .where(and(eq(movies.libraryId, current.libraryId), eq(movies.tmdbId, tmdbId), ne(movies.id, movieId)))
      .get();
    let targetId = movieId;
    if (twin) {
      this.db.update(mediaFiles).set({ movieId: twin.id }).where(eq(mediaFiles.movieId, movieId)).run();
      this.db.delete(movies).where(eq(movies.id, movieId)).run();
      targetId = twin.id;
      log.info(`Merged duplicate of "${d.title}" into existing item`);
    }

    const director = d.credits?.crew?.find((c) => c.job === 'Director')?.name ?? null;
    this.db.transaction((tx) => {
      tx.update(movies)
        .set({
          tmdbId,
          imdbId: d.imdb_id ?? d.external_ids?.imdb_id ?? null,
          title: d.title || current.parsedTitle,
          sortTitle: sortTitle(d.title || current.parsedTitle),
          originalTitle: d.original_title ?? null,
          year: yearOf(d.release_date) ?? current.parsedYear,
          overview: d.overview || null,
          tagline: d.tagline || null,
          translations: JSON.stringify(mergeTranslations(parseTranslations(current.translations), fromTmdb(d.translations))),
          runtime: d.runtime ?? null,
          releaseDate: d.release_date || null,
          rating: d.vote_average ?? null,
          voteCount: d.vote_count ?? null,
          director,
          posterPath: d.poster_path ?? null,
          backdropPath: d.backdrop_path ?? null,
          matchStatus: status,
          matchConfidence: confidence,
          metadataUpdatedAt: Date.now(),
        })
        .where(eq(movies.id, targetId))
        .run();
      this.replaceGenres(tx as unknown as DB, 'movie', targetId, d.genres ?? []);
      this.replaceCredits(tx as unknown as DB, 'movie', targetId, d.credits?.cast ?? [], d.credits?.crew ?? []);
      this.syncAutoCollection(tx as unknown as DB, targetId, d.belongs_to_collection ?? null);
    });
    await this.images.prefetch([
      ['w342', d.poster_path],
      ['w1280', d.backdrop_path],
      ['w342', d.belongs_to_collection?.poster_path ?? null],
      ['w1280', d.belongs_to_collection?.backdrop_path ?? null],
    ]);
    await this.rate('movie', targetId, tmdbId);
    log.info(`Metadata updated for movie "${d.title}"`);
    return targetId;
  }

  /**
   * One-off job for libraries matched before collections existed: looks up only the TMDB collection of
   * every matched movie. Returns false when TMDB could not be reached, so it can be retried later.
   */
  async backfillCollections(): Promise<boolean> {
    if (!this.enabled) return false;
    const rows = this.db
      .select({ id: movies.id, tmdbId: movies.tmdbId })
      .from(movies)
      .where(and(isNotNull(movies.tmdbId), inArray(movies.matchStatus, ['matched', 'manual'])))
      .all();
    if (rows.length) log.info(`Looking up collections for ${rows.length} movies`);
    for (const r of rows) {
      try {
        const d = await this.tmdb.movie(r.tmdbId!);
        if (!this.db.select({ id: movies.id }).from(movies).where(eq(movies.id, r.id)).get()) continue;
        this.db.transaction((tx) => this.syncAutoCollection(tx as unknown as DB, r.id, d.belongs_to_collection ?? null));
        await this.images.prefetch([
          ['w342', d.belongs_to_collection?.poster_path ?? null],
          ['w1280', d.belongs_to_collection?.backdrop_path ?? null],
        ]);
      } catch (err) {
        if (err instanceof TmdbError && err.status !== null) continue; // e.g. removed from TMDB: skip this movie
        log.warn('Collection lookup stopped — TMDB is unreachable; will retry on the next start', err);
        return false;
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- shows

  async matchShow(showId: number, force = false): Promise<MatchResult> {
    if (!this.enabled) return 'skipped';
    const show = this.db.select().from(shows).where(eq(shows.id, showId)).get();
    if (!show) return 'skipped';
    try {
      if (show.tmdbId && (force || show.matchStatus !== 'unmatched')) {
        await this.applyShow(showId, show.tmdbId, show.matchStatus === 'manual' ? 'manual' : 'matched', show.matchConfidence ?? 1);
        return 'matched';
      }
      const ranked = await this.searchShowCandidates(show.parsedTitle, show.parsedYear);
      const best = pickBest(ranked);
      if (!best) {
        this.db
          .update(shows)
          .set({ matchStatus: 'unmatched', matchConfidence: ranked[0]?.confidence ?? 0, metadataUpdatedAt: Date.now() })
          .where(eq(shows.id, showId))
          .run();
        log.info(`No confident match for show "${show.parsedTitle}" — needs review`);
        return 'unmatched';
      }
      await this.applyShow(showId, best.id, 'matched', best.confidence);
      return 'matched';
    } catch (err) {
      log.warn(`Metadata lookup failed for show "${show.parsedTitle}"`, err);
      return 'failed';
    }
  }

  async applyShow(showId: number, tmdbId: number, status: 'matched' | 'manual', confidence: number): Promise<void> {
    const d = await this.tmdb.show(tmdbId);
    const current = this.db.select().from(shows).where(eq(shows.id, showId)).get();
    if (!current) return;
    this.db.transaction((tx) => {
      tx.update(shows)
        .set({
          tmdbId,
          imdbId: d.external_ids?.imdb_id ?? null,
          tvdbId: d.external_ids?.tvdb_id ?? null,
          title: d.name || current.parsedTitle,
          sortTitle: sortTitle(d.name || current.parsedTitle),
          originalTitle: d.original_name ?? null,
          year: yearOf(d.first_air_date) ?? current.parsedYear,
          overview: d.overview || null,
          translations: JSON.stringify(mergeTranslations(parseTranslations(current.translations), fromTmdb(d.translations))),
          firstAirDate: d.first_air_date || null,
          status: d.status ?? null,
          nextAirDate: nextAirDateOf(d),
          network: d.networks?.[0]?.name ?? null,
          rating: d.vote_average ?? null,
          voteCount: d.vote_count ?? null,
          posterPath: d.poster_path ?? null,
          backdropPath: d.backdrop_path ?? null,
          matchStatus: status,
          matchConfidence: confidence,
          metadataUpdatedAt: Date.now(),
        })
        .where(eq(shows.id, showId))
        .run();
      this.replaceGenres(tx as unknown as DB, 'show', showId, d.genres ?? []);
      this.replaceCredits(tx as unknown as DB, 'show', showId, d.credits?.cast ?? [], d.credits?.crew ?? []);
    });
    await this.images.prefetch([
      ['w342', d.poster_path],
      ['w1280', d.backdrop_path],
    ]);
    const localSeasons = this.db.select({ n: seasons.seasonNumber }).from(seasons).where(eq(seasons.showId, showId)).all().map((s) => s.n);
    const extra = announcedSeasons(d, localSeasons);
    await this.updateSeasons(showId, tmdbId, [...localSeasons, ...extra], d.episode_run_time?.[0] ?? null);
    // Episodes of seasons no longer looked at (deleted here, or TMDB moved on) are forgotten.
    const kept = [...localSeasons, ...extra];
    this.db.delete(upcomingEpisodes).where(and(eq(upcomingEpisodes.showId, showId), kept.length ? notInArray(upcomingEpisodes.seasonNumber, kept) : undefined)).run();
    await this.rate('show', showId, tmdbId);
    log.info(`Metadata updated for show "${d.name}"`);
  }

  /** Refreshes season + episode metadata for seasons that exist locally. */
  async updateSeasons(showId: number, tmdbId: number, seasonNumbers: number[], fallbackRuntime: number | null = null): Promise<void> {
    for (const n of seasonNumbers) {
      let s;
      try {
        s = await this.tmdb.season(tmdbId, n);
      } catch (err) {
        if (err instanceof TmdbError && err.status === 404) continue;
        log.warn(`Could not load season ${n} metadata`, err);
        continue;
      }
      const seasonRow = this.db
        .select()
        .from(seasons)
        .where(and(eq(seasons.showId, showId), eq(seasons.seasonNumber, n)))
        .get();
      this.storeUpcoming(showId, n, s, fallbackRuntime);
      if (!seasonRow) {
        // A season that is not here yet: only its episodes, for the show page.
        await this.images.prefetch((s.episodes ?? []).map((e) => ['w300', e.still_path ?? null] as [string, string | null]));
        await this.translateSeason(tmdbId, n, null, showId);
        continue;
      }
      this.db
        .update(seasons)
        .set({ name: s.name ?? null, overview: s.overview || null, airDate: s.air_date ?? null, posterPath: s.poster_path ?? null })
        .where(eq(seasons.id, seasonRow.id))
        .run();
      const localEps = this.db.select().from(episodes).where(eq(episodes.seasonId, seasonRow.id)).all();
      const stills: Array<[string, string | null]> = [];
      for (const ep of localEps) {
        const meta = s.episodes?.find((e) => e.episode_number === ep.episodeNumber);
        if (!meta) continue;
        this.db
          .update(episodes)
          .set({
            title: meta.name || ep.title,
            overview: meta.overview || null,
            airDate: meta.air_date ?? null,
            runtime: meta.runtime ?? fallbackRuntime,
            rating: meta.vote_average ?? null,
            stillPath: meta.still_path ?? null,
          })
          .where(eq(episodes.id, ep.id))
          .run();
        stills.push(['w300', meta.still_path ?? null]);
      }
      await this.images.prefetch([['w342', s.poster_path ?? null], ...stills]);
      await this.translateSeason(tmdbId, n, seasonRow.id, showId);
    }
  }

  /**
   * Keeps the episodes of a season that TMDB has and the server does not (announced or not fetched
   * yet). Specials are left out. Episodes that arrive later are filtered out when the page is built.
   */
  private storeUpcoming(showId: number, seasonNumber: number, s: TmdbSeasonDetails, fallbackRuntime: number | null): void {
    if (seasonNumber === 0) return;
    const here = new Set(
      this.db
        .select({ n: episodes.episodeNumber })
        .from(episodes)
        .where(and(eq(episodes.showId, showId), eq(episodes.seasonNumber, seasonNumber)))
        .all()
        .map((e) => e.n),
    );
    const old = new Map(
      this.db
        .select()
        .from(upcomingEpisodes)
        .where(and(eq(upcomingEpisodes.showId, showId), eq(upcomingEpisodes.seasonNumber, seasonNumber)))
        .all()
        .map((e) => [e.episodeNumber, e]),
    );
    this.db.transaction((tx) => {
      tx.delete(upcomingEpisodes).where(and(eq(upcomingEpisodes.showId, showId), eq(upcomingEpisodes.seasonNumber, seasonNumber))).run();
      for (const e of s.episodes ?? []) {
        if (!Number.isInteger(e.episode_number) || e.episode_number < 0 || here.has(e.episode_number)) continue;
        tx.insert(upcomingEpisodes)
          .values({
            showId,
            seasonNumber,
            episodeNumber: e.episode_number,
            title: e.name?.trim() || null,
            overview: e.overview?.trim() || null,
            translations: old.get(e.episode_number)?.translations ?? null,
            airDate: validDate(e.air_date),
            runtime: e.runtime ?? fallbackRuntime,
            stillPath: e.still_path ?? null,
          })
          .run();
      }
    });
  }

  /** Interface languages the metadata is not fetched in: their titles and descriptions are kept as translations. */
  private otherLanguages() {
    const primary = uiLanguageOf(this.tmdb.language());
    return UI_LANGUAGES.filter((l) => l !== primary);
  }

  /**
   * A season's episodes in the other interface language(s): one more request per season and
   * language. TMDB's placeholder names ("Episode 3") and empty descriptions are not kept.
   */
  async translateSeason(tmdbId: number, seasonNumber: number, seasonId: number | null, showId?: number): Promise<void> {
    for (const lang of this.otherLanguages()) {
      let s;
      try {
        s = await this.tmdb.season(tmdbId, seasonNumber, lang === 'nl' ? 'nl-NL' : 'en-US');
      } catch (err) {
        log.debug(`No ${lang} translation of season ${seasonNumber}: ${(err as Error).message}`);
        continue;
      }
      const placeholder = /^(episode|aflevering)\s+\d+$/i;
      const entryOf = (n: number) => {
        const meta = s.episodes?.find((e) => e.episode_number === n);
        if (!meta) return null;
        const entry = { ...(meta.name?.trim() && !placeholder.test(meta.name.trim()) ? { title: meta.name.trim() } : {}), ...(meta.overview?.trim() ? { overview: meta.overview.trim() } : {}) };
        return Object.keys(entry).length ? entry : null;
      };
      if (seasonId !== null) {
        const season = this.db.select({ translations: seasons.translations }).from(seasons).where(eq(seasons.id, seasonId)).get();
        const seasonT: Translations = { [lang]: { ...(s.overview?.trim() ? { overview: s.overview.trim() } : {}) } };
        if (Object.keys(seasonT[lang]!).length) this.db.update(seasons).set({ translations: JSON.stringify(mergeTranslations(parseTranslations(season?.translations), seasonT)) }).where(eq(seasons.id, seasonId)).run();
        for (const ep of this.db.select().from(episodes).where(eq(episodes.seasonId, seasonId)).all()) {
          const entry = entryOf(ep.episodeNumber);
          if (entry) this.db.update(episodes).set({ translations: JSON.stringify(mergeTranslations(parseTranslations(ep.translations), { [lang]: entry })) }).where(eq(episodes.id, ep.id)).run();
        }
      }
      if (showId !== undefined) {
        for (const ep of this.db.select().from(upcomingEpisodes).where(and(eq(upcomingEpisodes.showId, showId), eq(upcomingEpisodes.seasonNumber, seasonNumber))).all()) {
          const entry = entryOf(ep.episodeNumber);
          if (entry) this.db.update(upcomingEpisodes).set({ translations: JSON.stringify(mergeTranslations(parseTranslations(ep.translations), { [lang]: entry })) }).where(eq(upcomingEpisodes.id, ep.id)).run();
        }
      }
    }
  }

  /**
   * Items matched before translations were kept: their translations only (a request per movie,
   * show and season, at TMDB's pace). Nothing else is changed. Returns how many items were done;
   * stops (to try again later) when TMDB cannot be reached.
   */
  async backfillTranslations(limit = 200): Promise<number> {
    if (!this.enabled) return 0;
    let done = 0;
    try {
      for (const m of this.db.select({ id: movies.id, tmdbId: movies.tmdbId, translations: movies.translations }).from(movies).where(and(isNotNull(movies.tmdbId), inArray(movies.matchStatus, ['matched', 'manual']), sql`${movies.translations} is null`)).limit(limit).all()) {
        const t = await this.tmdb.translations('movie', m.tmdbId!).catch((err) => (err instanceof TmdbError && err.status !== null ? {} : Promise.reject(err)));
        this.db.update(movies).set({ translations: JSON.stringify(mergeTranslations(parseTranslations(m.translations), fromTmdb(t))) }).where(eq(movies.id, m.id)).run();
        done++;
      }
      for (const s of this.db.select({ id: shows.id, tmdbId: shows.tmdbId, translations: shows.translations }).from(shows).where(and(isNotNull(shows.tmdbId), inArray(shows.matchStatus, ['matched', 'manual']), sql`${shows.translations} is null`)).limit(Math.max(0, limit - done)).all()) {
        const t = await this.tmdb.translations('tv', s.tmdbId!).catch((err) => (err instanceof TmdbError && err.status !== null ? {} : Promise.reject(err)));
        this.db.update(shows).set({ translations: JSON.stringify(mergeTranslations(parseTranslations(s.translations), fromTmdb(t))) }).where(eq(shows.id, s.id)).run();
        for (const season of this.db.select({ id: seasons.id, n: seasons.seasonNumber }).from(seasons).where(eq(seasons.showId, s.id)).all()) await this.translateSeason(s.tmdbId!, season.n, season.id);
        done++;
      }
    } catch (err) {
      log.warn('Looking up translations stopped — TMDB is unreachable; will try again later', err);
    }
    if (done) log.info(`Translations looked up for ${done} item${done === 1 ? '' : 's'}`);
    return done;
  }

  /**
   * The age rating of a movie or show (for kids profiles). A title TMDB has no rating for (yet) is
   * noted as checked without an age. Returns false when the lookup failed (left for later).
   */
  async rate(kind: 'movie' | 'show', id: number, tmdbId: number): Promise<boolean> {
    let rating;
    try {
      rating = pickRating(await this.tmdb.ratings(kind === 'movie' ? 'movie' : 'tv', tmdbId));
    } catch (err) {
      // Removed from TMDB: no rating. Anything else (unreachable, or vidalune.com not passing these
      // lookups on yet) is tried again later.
      if (!(err instanceof TmdbError && err.status === 404)) return false;
      rating = { certification: null, minAge: null };
    }
    const table = kind === 'movie' ? movies : shows;
    this.db.update(table).set({ certification: rating.certification, minAge: rating.minAge, ratingCheckedAt: Date.now() }).where(eq(table.id, id)).run();
    return true;
  }

  /**
   * Titles without an age rating yet: never looked up, or looked up over a week ago without one (a
   * new release gets its rating later). A few hundred at a time, at TMDB's pace. Returns how many.
   */
  async backfillRatings(limit = 300, now = Date.now()): Promise<number> {
    if (!this.enabled) return 0;
    let done = 0;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    for (const kind of ['movie', 'show'] as const) {
      const table = kind === 'movie' ? movies : shows;
      const rows = this.db
        .select({ id: table.id, tmdbId: table.tmdbId })
        .from(table)
        .where(and(isNotNull(table.tmdbId), inArray(table.matchStatus, ['matched', 'manual']), or(isNull(table.ratingCheckedAt), and(isNull(table.minAge), lt(table.ratingCheckedAt, weekAgo)))))
        .limit(Math.max(0, limit - done))
        .all();
      for (const r of rows) {
        if (!(await this.rate(kind, r.id, r.tmdbId!))) {
          log.warn('Looking up age ratings stopped — TMDB could not be asked; will try again later');
          return done;
        }
        done++;
      }
    }
    if (done) log.info(`Age ratings looked up for ${done} item${done === 1 ? '' : 's'}`);
    return done;
  }

  /** Called by the scanner when new episodes appear for an already matched show. */
  async refreshShowSeasons(showId: number, seasonNumbers: number[]): Promise<void> {
    if (!this.enabled || seasonNumbers.length === 0) return;
    const show = this.db.select().from(shows).where(eq(shows.id, showId)).get();
    if (!show?.tmdbId || (show.matchStatus !== 'matched' && show.matchStatus !== 'manual')) return;
    await this.updateSeasons(showId, show.tmdbId, seasonNumbers);
  }

  // ---------------------------------------------------------------- helpers

  /** Links a movie to its TMDB collection (or unlinks it) and drops automatic collections left empty. */
  private syncAutoCollection(db: DB, movieId: number, c: TmdbMovieDetails['belongs_to_collection']): void {
    const autoIds = db.select({ id: collections.id }).from(collections).where(eq(collections.kind, 'auto'));
    db.delete(collectionItems)
      .where(and(eq(collectionItems.movieId, movieId), inArray(collectionItems.collectionId, autoIds)))
      .run();
    if (c) {
      const values = { name: c.name, sortTitle: sortTitle(c.name), posterPath: c.poster_path ?? null, backdropPath: c.backdrop_path ?? null, updatedAt: Date.now() };
      const row = db
        .insert(collections)
        .values({ kind: 'auto', tmdbId: c.id, ...values })
        .onConflictDoUpdate({ target: collections.tmdbId, set: values })
        .returning()
        .get();
      db.insert(collectionItems).values({ collectionId: row.id, movieId }).onConflictDoNothing().run();
    }
    db.delete(collections)
      .where(
        and(
          eq(collections.kind, 'auto'),
          notExists(db.select({ one: sql`1` }).from(collectionItems).where(eq(collectionItems.collectionId, collections.id))),
        ),
      )
      .run();
  }

  private replaceGenres(db: DB, kind: 'movie' | 'show', id: number, list: TmdbGenre[]): void {
    if (kind === 'movie') db.delete(movieGenres).where(eq(movieGenres.movieId, id)).run();
    else db.delete(showGenres).where(eq(showGenres.showId, id)).run();
    for (const g of list) {
      const row =
        db.select().from(genres).where(eq(genres.name, g.name)).get() ??
        db.insert(genres).values({ name: g.name }).returning().get();
      if (kind === 'movie') db.insert(movieGenres).values({ movieId: id, genreId: row.id }).onConflictDoNothing().run();
      else db.insert(showGenres).values({ showId: id, genreId: row.id }).onConflictDoNothing().run();
    }
  }

  private replaceCredits(db: DB, kind: 'movie' | 'show', id: number, cast: TmdbCast[], crew: TmdbCrew[]): void {
    if (kind === 'movie') db.delete(credits).where(eq(credits.movieId, id)).run();
    else db.delete(credits).where(eq(credits.showId, id)).run();
    const upsertPerson = (p: { id: number; name: string; profile_path: string | null }) =>
      db
        .insert(people)
        .values({ tmdbId: p.id, name: p.name, profilePath: p.profile_path ?? null })
        .onConflictDoUpdate({ target: people.tmdbId, set: { name: p.name, profilePath: p.profile_path ?? null } })
        .returning()
        .get();
    const topCast = [...cast].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, MAX_CAST);
    topCast.forEach((c, i) => {
      const person = upsertPerson(c);
      db.insert(credits)
        .values({ movieId: kind === 'movie' ? id : null, showId: kind === 'show' ? id : null, personId: person.id, kind: 'cast', role: c.character ?? null, sortOrder: i })
        .run();
    });
    const keyCrew = crew.filter((c) => ['Director', 'Screenplay', 'Writer', 'Creator', 'Executive Producer'].includes(c.job)).slice(0, 8);
    keyCrew.forEach((c, i) => {
      const person = upsertPerson(c);
      db.insert(credits)
        .values({ movieId: kind === 'movie' ? id : null, showId: kind === 'show' ? id : null, personId: person.id, kind: 'crew', role: c.job, sortOrder: i })
        .run();
    });
  }

  /** Clears metadata from items and marks them for a fresh match (used by "Fix match → unmatch"). */
  resetMovies(ids: number[]): void {
    if (ids.length) this.db.update(movies).set({ tmdbId: null, matchStatus: 'pending' }).where(inArray(movies.id, ids)).run();
  }
}

/**
 * When the next episode airs (YYYY-MM-DD), from TMDB's `next_episode_to_air`; null for a show that
 * ended or was cancelled, or when no date is known.
 */
/** A YYYY-MM-DD date from TMDB, or null. */
function validDate(value: string | null | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/**
 * Seasons not on the server whose episodes the show page lists: every season TMDB has (specials left
 * out), so the page shows the whole show in order and not only the newest one. When TMDB gives no
 * season list, the season of the next episode and of the latest aired one, when newer than anything here.
 */
export function announcedSeasons(d: Pick<TmdbTvDetails, 'next_episode_to_air' | 'last_episode_to_air' | 'seasons'>, local: number[]): number[] {
  const out = new Set<number>();
  const add = (n: number | undefined) => {
    if (Number.isInteger(n) && n! > 0 && n! <= 1000 && !local.includes(n!)) out.add(n!);
  };
  if (d.seasons?.length) {
    for (const s of d.seasons) add(s.season_number);
  } else {
    const newest = local.filter((n) => n > 0).reduce((a, b) => Math.max(a, b), 0);
    add(d.next_episode_to_air?.season_number);
    const last = d.last_episode_to_air?.season_number;
    if (Number.isInteger(last) && last! > newest) add(last);
  }
  return [...out].sort((a, b) => a - b);
}

export function nextAirDateOf(d: { status?: string; next_episode_to_air?: { air_date?: string | null } | null }): string | null {
  if (d.status === 'Ended' || d.status === 'Canceled') return null;
  const date = d.next_episode_to_air?.air_date;
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}
