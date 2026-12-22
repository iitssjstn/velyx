import { sql } from 'drizzle-orm';
import {
  sqliteTable,
  blob,
  text,
  integer,
  real,
  index,
  uniqueIndex,
  primaryKey,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

const now = sql`(unixepoch() * 1000)`;

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  displayName: text('display_name'),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['admin', 'user'] }).notNull().default('user'),
  disabled: integer('disabled', { mode: 'boolean' }).notNull().default(false),
  avatarFile: text('avatar_file'),
  /** When false, the user only sees the libraries listed in user_libraries. Admins always see everything. */
  allLibraries: integer('all_libraries', { mode: 'boolean' }).notNull().default(true),
  /** When false, the user does not see Seerr (catalogue rows, search outside the library, requests). Admins always do. */
  seerrAccess: integer('seerr_access', { mode: 'boolean' }).notNull().default(true),
  /** Requests this account may make per hour; null = the usual limit (20), 0 = no limit. */
  requestLimit: integer('request_limit'),
  /** Playback language preferences (ISO 639-1 codes; '' = no preference). */
  prefAudioLanguage: text('pref_audio_language').notNull().default(''),
  prefSubtitleLanguage: text('pref_subtitle_language').notNull().default(''),
  prefSubtitleFallback: text('pref_subtitle_fallback').notNull().default(''),
  /** remember = reuse the last choice; always; foreign = only when the audio is in another language; forced; off. */
  prefSubtitleMode: text('pref_subtitle_mode', { enum: ['remember', 'always', 'foreign', 'forced', 'off'] }).notNull().default('remember'),
  /** JSON account style; null preserves each device's local subtitle settings. */
  prefSubtitleStyle: text('pref_subtitle_style'),
  /** The TV app's own style: a TV is watched from further away, so it keeps its own size. */
  prefSubtitleStyleTv: text('pref_subtitle_style_tv'),
  /** Skipping detected intros / credits: never offer, offer a button (ask), or skip automatically. */
  prefSkipIntro: text('pref_skip_intro', { enum: ['never', 'ask', 'always'] }).notNull().default('ask'),
  prefSkipCredits: text('pref_skip_credits', { enum: ['never', 'ask', 'always'] }).notNull().default('ask'),
  /** Skipping a detected recap ("previously on"). */
  prefSkipRecap: text('pref_skip_recap', { enum: ['never', 'ask', 'always'] }).notNull().default('ask'),
  /** How audio is processed: normal, voices boosted, or night (voices boosted and loud scenes softened). */
  prefAudioMode: text('pref_audio_mode', { enum: ['normal', 'voices', 'night'] }).notNull().default('normal'),
  /** Interface language (en, nl, …); independent of the audio/subtitle languages above. */
  language: text('language').notNull().default('en'),
  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now),
  lastLoginAt: integer('last_login_at'),
  /**
   * Profiles: a profile is a row of its own (so its progress, lists and preferences are its own), owned by
   * the account it belongs to. Null for an account itself (its main profile). A profile never signs in.
   */
  ownerId: integer('owner_id').references((): AnySQLiteColumn => users.id, { onDelete: 'cascade' }),
  /** argon2 hash of the profile's PIN (4 digits); null = no PIN. */
  pinHash: text('pin_hash'),
  /** A children's profile: only titles rated for this age or younger (never unrated ones). Null = no limit. */
  maxAge: integer('max_age'),
  /** The profile's colour (one of the fixed avatar colours). */
  color: text('color'),
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(), // sha256 of the session token
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now),
    expiresAt: integer('expires_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull().default(now),
    userAgent: text('user_agent'),
    /** Client address when the session was created / last refreshed (as seen through trusted proxies). */
    ip: text('ip'),
    /** 'web' (browser, cookie) or 'app' (the Vidalune app, bearer token). */
    client: text('client', { enum: ['web', 'app'] }).notNull().default('web'),
    /** The name an app gave its device ("Pixel 8"), shown in the session list. */
    deviceName: text('device_name'),
    /** The profile this sign-in watches as; null = the account's main profile. Removing the profile signs it out. */
    profileId: integer('profile_id').references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** Files whose folder is there but empty: a drive that is not mounted, or one that was wiped. */
export interface KeptFiles {
  files: number;
  folders: string[];
}

export const libraries = sqliteTable('libraries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ['movies', 'shows', 'music'] }).notNull(),
  path: text('path').notNull().unique(),
  createdAt: integer('created_at').notNull().default(now),
  lastScanAt: integer('last_scan_at'),
  lastScanStatus: text('last_scan_status'),
  lastScanMessage: text('last_scan_message'),
  lastScanDurationMs: integer('last_scan_duration_ms'),
  lastSuccessAt: integer('last_success_at'),
  lastFailureAt: integer('last_failure_at'),
  /** Files the last scan kept because their folder was empty (status 'empty'): how many, and which folders. */
  lastScanKept: text('last_scan_kept', { mode: 'json' }).$type<KeptFiles>(),
});

export const userLibraries = sqliteTable(
  'user_libraries',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.libraryId] }), index('user_libraries_library_idx').on(t.libraryId)],
);

export const movies = sqliteTable(
  'movies',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    groupKey: text('group_key').notNull(),
    tmdbId: integer('tmdb_id'),
    imdbId: text('imdb_id'),
    title: text('title').notNull(),
    sortTitle: text('sort_title').notNull(),
    originalTitle: text('original_title'),
    year: integer('year'),
    overview: text('overview'),
  /** Titles and descriptions in the interface languages (JSON: {en, nl}), next to the stored ones. */
  translations: text('translations'),
    tagline: text('tagline'),
    runtime: integer('runtime'),
    releaseDate: text('release_date'),
    rating: real('rating'),
    voteCount: integer('vote_count'),
    director: text('director'),
    posterPath: text('poster_path'),
    backdropPath: text('backdrop_path'),
    parsedTitle: text('parsed_title').notNull(),
    parsedYear: integer('parsed_year'),
    matchStatus: text('match_status', { enum: ['pending', 'matched', 'unmatched', 'manual'] })
      .notNull()
      .default('pending'),
    matchConfidence: real('match_confidence'),
    metadataUpdatedAt: integer('metadata_updated_at'),
    /** Age rating from TMDB (e.g. "12", "PG-13") and the youngest age it allows; null = not known (yet). */
    certification: text('certification'),
    minAge: integer('min_age'),
    /** When the rating was last asked of TMDB (null = never; asked again after a while when unknown). */
    ratingCheckedAt: integer('rating_checked_at'),
    addedAt: integer('added_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('movies_group_idx').on(t.libraryId, t.groupKey),
    index('movies_sort_idx').on(t.sortTitle),
    index('movies_added_idx').on(t.addedAt),
    index('movies_tmdb_idx').on(t.tmdbId),
    index('movies_year_idx').on(t.year),
    index('movies_rating_idx').on(t.rating),
  ],
);

export const shows = sqliteTable(
  'shows',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    groupKey: text('group_key').notNull(),
    tmdbId: integer('tmdb_id'),
    imdbId: text('imdb_id'),
    tvdbId: integer('tvdb_id'),
    title: text('title').notNull(),
    sortTitle: text('sort_title').notNull(),
    originalTitle: text('original_title'),
    year: integer('year'),
    overview: text('overview'),
  /** Titles and descriptions in the interface languages (JSON: {en, nl}), next to the stored ones. */
  translations: text('translations'),
    firstAirDate: text('first_air_date'),
    status: text('status'),
    /** When the next episode airs (TMDB `next_episode_to_air`, YYYY-MM-DD); null when none is planned. */
    nextAirDate: text('next_air_date'),
    network: text('network'),
    rating: real('rating'),
    voteCount: integer('vote_count'),
    posterPath: text('poster_path'),
    backdropPath: text('backdrop_path'),
    parsedTitle: text('parsed_title').notNull(),
    parsedYear: integer('parsed_year'),
    matchStatus: text('match_status', { enum: ['pending', 'matched', 'unmatched', 'manual'] })
      .notNull()
      .default('pending'),
    matchConfidence: real('match_confidence'),
    metadataUpdatedAt: integer('metadata_updated_at'),
    certification: text('certification'),
    minAge: integer('min_age'),
    ratingCheckedAt: integer('rating_checked_at'),
    addedAt: integer('added_at').notNull().default(now),
    lastEpisodeAddedAt: integer('last_episode_added_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('shows_group_idx').on(t.libraryId, t.groupKey),
    index('shows_sort_idx').on(t.sortTitle),
    index('shows_added_idx').on(t.lastEpisodeAddedAt),
    index('shows_year_idx').on(t.year),
    index('shows_rating_idx').on(t.rating),
  ],
);

export const seasons = sqliteTable(
  'seasons',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    seasonNumber: integer('season_number').notNull(),
    name: text('name'),
    overview: text('overview'),
  /** Titles and descriptions in the interface languages (JSON: {en, nl}), next to the stored ones. */
  translations: text('translations'),
    airDate: text('air_date'),
    posterPath: text('poster_path'),
  },
  (t) => [uniqueIndex('seasons_show_num_idx').on(t.showId, t.seasonNumber)],
);

export const episodes = sqliteTable(
  'episodes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    seasonId: integer('season_id')
      .notNull()
      .references(() => seasons.id, { onDelete: 'cascade' }),
    seasonNumber: integer('season_number').notNull(),
    episodeNumber: integer('episode_number').notNull(),
    title: text('title'),
    overview: text('overview'),
  /** Titles and descriptions in the interface languages (JSON: {en, nl}), next to the stored ones. */
  translations: text('translations'),
    airDate: text('air_date'),
    runtime: integer('runtime'),
    rating: real('rating'),
    stillPath: text('still_path'),
    addedAt: integer('added_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('episodes_show_se_idx').on(t.showId, t.seasonNumber, t.episodeNumber),
    index('episodes_season_idx').on(t.seasonId),
    index('episodes_added_idx').on(t.addedAt),
  ],
);

/**
 * Episodes TMDB knows that are not on the server (yet): announced, or aired but not fetched. Kept per
 * show for the seasons on the server and the season of the next (or latest) episode, so a show page
 * can say what comes next and when. Never played, counted or cleaned up like real episodes.
 */
export const upcomingEpisodes = sqliteTable(
  'upcoming_episodes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    seasonNumber: integer('season_number').notNull(),
    episodeNumber: integer('episode_number').notNull(),
    title: text('title'),
    overview: text('overview'),
    translations: text('translations'),
    airDate: text('air_date'),
    runtime: integer('runtime'),
    stillPath: text('still_path'),
  },
  (t) => [uniqueIndex('upcoming_show_se_idx').on(t.showId, t.seasonNumber, t.episodeNumber)],
);

export interface AudioTrackInfo {
  index: number;
  codec: string | null;
  language: string | null;
  channels: number | null;
  channelLayout: string | null;
  title: string | null;
  isDefault: boolean;
}

export interface SubtitleTrackInfo {
  index: number;
  codec: string | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
  textBased: boolean;
}

export const mediaFiles = sqliteTable(
  'media_files',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
    path: text('path').notNull().unique(),
    size: integer('size').notNull(),
    mtimeMs: integer('mtime_ms').notNull(),
    container: text('container'),
    durationSec: real('duration_sec'),
    bitrate: integer('bitrate'),
    videoCodec: text('video_codec'),
    videoProfile: text('video_profile'),
    /** null = not analysed yet (files probed before 0.4.0). */
    videoBitDepth: integer('video_bit_depth'),
    videoRange: text('video_range', { enum: ['SDR', 'HDR10', 'HLG', 'DV'] }),
    width: integer('width'),
    height: integer('height'),
    fps: real('fps'),
    audioCodec: text('audio_codec'),
    audioChannels: integer('audio_channels'),
    audioTracks: text('audio_tracks', { mode: 'json' }).$type<AudioTrackInfo[]>(),
    subtitleTracks: text('subtitle_tracks', { mode: 'json' }).$type<SubtitleTrackInfo[]>(),
    probeError: text('probe_error'),
    addedAt: integer('added_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('media_files_library_idx').on(t.libraryId),
    index('media_files_movie_idx').on(t.movieId),
    index('media_files_episode_idx').on(t.episodeId),
  ],
);

/** Persistently generated playback-friendly copies; the original media file remains untouched. */
export const optimizedMedia = sqliteTable(
  'optimized_media',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    mediaFileId: integer('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    profile: text('profile', { enum: ['compat-720p', 'compat-1080p'] }).notNull(),
    status: text('status', { enum: ['queued', 'processing', 'ready', 'failed', 'paused'] }).notNull().default('queued'),
    progress: integer('progress').notNull().default(0),
    outputPath: text('output_path').notNull(),
    sourceSize: integer('source_size').notNull(),
    sourceMtimeMs: integer('source_mtime_ms').notNull(),
    outputSize: integer('output_size'),
    probeJson: text('probe_json'),
    error: text('error'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('optimized_media_source_profile_idx').on(t.mediaFileId, t.profile),
    index('optimized_media_status_idx').on(t.status),
  ],
);

export const subtitles = sqliteTable(
  'subtitles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    mediaFileId: integer('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    format: text('format', { enum: ['srt', 'vtt'] }).notNull(),
    language: text('language'),
    label: text('label').notNull(),
    forced: integer('forced', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('subtitles_media_idx').on(t.mediaFileId),
    uniqueIndex('subtitles_path_idx').on(t.mediaFileId, t.path),
  ],
);

/**
 * Subtitles downloaded from OpenSubtitles for one media file. The files live in Vidalune's data folder
 * (never next to the media); anyone who can see the file can use them once one person fetched them.
 */
export const onlineSubtitles = sqliteTable(
  'online_subtitles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    mediaFileId: integer('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['opensubtitles'] }).notNull().default('opensubtitles'),
    providerFileId: integer('provider_file_id').notNull(),
    /** Lower-case language code as the provider names it ("en", "nl", "pt-br"). */
    language: text('language').notNull(),
    release: text('release'),
    hearingImpaired: integer('hearing_impaired', { mode: 'boolean' }).notNull().default(false),
    forced: integer('forced', { mode: 'boolean' }).notNull().default(false),
    /** File name inside the online subtitles folder. */
    fileName: text('file_name').notNull(),
    /** Seconds the subtitle shows later (positive) or earlier (negative) to match this file. */
    delaySec: real('delay_sec').notNull().default(0),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('online_subtitles_media_idx').on(t.mediaFileId), uniqueIndex('online_subtitles_file_idx').on(t.mediaFileId, t.provider, t.providerFileId)],
);

/**
 * The sync correction of a subtitle that came with a file (next to it, or inside it), set by a viewer so
 * the subtitle matches the picture. Kept per file, so it holds for everyone who watches that file, on every
 * device. Fetched subtitles keep theirs in `online_subtitles.delay_sec`.
 */
export const subtitleDelays = sqliteTable(
  'subtitle_delays',
  {
    mediaFileId: integer('media_file_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    /** The subtitle as the player knows it: `ext-<subtitle id>` or `emb-<stream index>`. */
    subtitleKey: text('subtitle_key').notNull(),
    /** Seconds the subtitle shows later (positive) or earlier (negative). */
    delaySec: real('delay_sec').notNull(),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.mediaFileId, t.subtitleKey] })],
);

export const genres = sqliteTable('genres', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

export const movieGenres = sqliteTable(
  'movie_genres',
  {
    movieId: integer('movie_id')
      .notNull()
      .references(() => movies.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.movieId, t.genreId] }), index('movie_genres_genre_idx').on(t.genreId)],
);

export const showGenres = sqliteTable(
  'show_genres',
  {
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    genreId: integer('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.showId, t.genreId] }), index('show_genres_genre_idx').on(t.genreId)],
);

export const people = sqliteTable('people', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tmdbId: integer('tmdb_id').notNull().unique(),
  name: text('name').notNull(),
  profilePath: text('profile_path'),
});

export const credits = sqliteTable(
  'credits',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    showId: integer('show_id').references(() => shows.id, { onDelete: 'cascade' }),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['cast', 'crew'] }).notNull(),
    role: text('role'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('credits_movie_idx').on(t.movieId), index('credits_show_idx').on(t.showId), index('credits_person_idx').on(t.personId)],
);

export const watchProgress = sqliteTable(
  'watch_progress',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
    positionSec: real('position_sec').notNull().default(0),
    durationSec: real('duration_sec').notNull().default(0),
    completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
    playCount: integer('play_count').notNull().default(0),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('progress_user_movie_idx').on(t.userId, t.movieId),
    uniqueIndex('progress_user_episode_idx').on(t.userId, t.episodeId),
    index('progress_user_updated_idx').on(t.userId, t.updatedAt),
  ],
);

export const favorites = sqliteTable(
  'favorites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    showId: integer('show_id').references(() => shows.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('favorites_user_movie_idx').on(t.userId, t.movieId),
    uniqueIndex('favorites_user_show_idx').on(t.userId, t.showId),
  ],
);

export const watchlist = sqliteTable(
  'watchlist',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    showId: integer('show_id').references(() => shows.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('watchlist_user_movie_idx').on(t.userId, t.movieId),
    uniqueIndex('watchlist_user_show_idx').on(t.userId, t.showId),
  ],
);

export const collections = sqliteTable(
  'collections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /**
     * 'auto' collections come from TMDB (e.g. "The Matrix Collection"); 'manual' ones are hand-picked
     * by an admin; 'smart' ones are saved filters (`rules`) evaluated for each viewer.
     */
    kind: text('kind', { enum: ['auto', 'manual', 'smart'] }).notNull(),
    /** Smart collections: JSON {"kind": "movies" | "shows", "query": {...list filters}}. */
    rules: text('rules'),
    tmdbId: integer('tmdb_id').unique(),
    name: text('name').notNull(),
    sortTitle: text('sort_title').notNull(),
    overview: text('overview'),
    posterPath: text('poster_path'),
    backdropPath: text('backdrop_path'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('collections_sort_idx').on(t.sortTitle)],
);

export const collectionItems = sqliteTable(
  'collection_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    collectionId: integer('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    showId: integer('show_id').references(() => shows.id, { onDelete: 'cascade' }),
    addedAt: integer('added_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('collection_items_movie_idx').on(t.collectionId, t.movieId),
    uniqueIndex('collection_items_show_idx').on(t.collectionId, t.showId),
    index('collection_items_movie_lookup_idx').on(t.movieId),
    index('collection_items_show_lookup_idx').on(t.showId),
  ],
);

/** Security-relevant and administrative actions. Never contains passwords, keys or session tokens. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: integer('at').notNull().default(now),
    /** Who did it; null for anonymous actions such as a failed sign-in, or when the user was deleted. */
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    /** Username at the time (kept when the user is later deleted). */
    actorName: text('actor_name'),
    action: text('action').notNull(),
    /** Human-readable subject, e.g. a library or user name. */
    target: text('target'),
    detail: text('detail'),
    ip: text('ip'),
  },
  (t) => [index('audit_at_idx').on(t.at), index('audit_action_idx').on(t.action, t.at)],
);

/**
 * Items a user removed from Continue Watching. An item reappears as soon as there is newer
 * activity (progress saved after `at`), so dismissing never loses watch history.
 */
export const continueDismissals = sqliteTable(
  'continue_dismissals',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 'movie' or 'show' (for episodes the whole show is dismissed). */
    kind: text('kind', { enum: ['movie', 'show'] }).notNull(),
    itemId: integer('item_id').notNull(),
    at: integer('at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.itemId] })],
);

/** A file as it was when it was replaced or disappeared: enough to say "1080p · H.264 · WEB · 4.2 GB". */
export interface FileSnapshot {
  name: string;
  size: number;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  videoRange: string | null;
  audioCodec: string | null;
  audioChannels: number | null;
  /** Release source from the file name, e.g. "Blu-ray", "WEB", "HDTV". */
  source: string | null;
}

/** What users had for an item whose files disappeared, restored when the item comes back. */
export interface RetiredUserData {
  progress: Array<{ userId: number; positionSec: number; durationSec: number; completed: boolean; playCount: number; updatedAt: number }>;
  favorites: Array<{ userId: number; createdAt: number }>;
  watchlist: Array<{ userId: number; createdAt: number }>;
  collections: Array<{ collectionId: number; addedAt: number }>;
  dismissals: Array<{ userId: number; at: number }>;
}

/**
 * Movies, shows and episodes whose last file disappeared (removed, renamed beyond recognition, or
 * replaced by a release that arrived later). Their user data is kept here for a while so it comes
 * back when the same title reappears — for example when download software swaps in a better release.
 */
export const retiredItems = sqliteTable(
  'retired_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: ['movie', 'show', 'episode'] }).notNull(),
    /** Where it was; null once that library was removed (its titles can still come back elsewhere). */
    libraryId: integer('library_id').references(() => libraries.id, { onDelete: 'set null' }),
    /** Movie or show group key (for episodes: the show's). */
    groupKey: text('group_key').notNull(),
    /** Movie or show TMDB id (for episodes: the show's). */
    tmdbId: integer('tmdb_id'),
    seasonNumber: integer('season_number'),
    episodeNumber: integer('episode_number'),
    title: text('title').notNull(),
    lastFile: text('last_file', { mode: 'json' }).$type<FileSnapshot>(),
    userData: text('user_data', { mode: 'json' }).$type<RetiredUserData>().notNull(),
    retiredAt: integer('retired_at').notNull().default(now),
  },
  (t) => [
    index('retired_group_idx').on(t.libraryId, t.kind, t.groupKey),
    index('retired_tmdb_idx').on(t.libraryId, t.kind, t.tmdbId),
    index('retired_at_idx').on(t.retiredAt),
  ],
);

/** A movie's or episode's file was replaced by another one (usually an upgrade). */
export const mediaReplacements = sqliteTable(
  'media_replacements',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'cascade' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'cascade' }),
    previous: text('previous', { mode: 'json' }).$type<FileSnapshot>().notNull(),
    current: text('current', { mode: 'json' }).$type<FileSnapshot>().notNull(),
    at: integer('at').notNull().default(now),
  },
  (t) => [index('replacements_movie_idx').on(t.movieId), index('replacements_episode_idx').on(t.episodeId), index('replacements_at_idx').on(t.at)],
);

/**
 * Detected (or manually set) intro, credits and post-credits parts of an episode. Times are in
 * seconds from the start of the file. Automatic results carry a confidence and the detector
 * version, so a better detector can redo them; manual ones are never overwritten.
 */
export const episodeSegments = sqliteTable('episode_segments', {
  episodeId: integer('episode_id')
    .primaryKey()
    .references(() => episodes.id, { onDelete: 'cascade' }),
  /** The file that was analysed; a different file (or size) means analyse again. */
  mediaFileId: integer('media_file_id').references(() => mediaFiles.id, { onDelete: 'set null' }),
  fileSize: integer('file_size'),
  /** A recap ("previously on") before the intro: clips of earlier episodes. */
  recapStart: real('recap_start'),
  recapEnd: real('recap_end'),
  recapConfidence: text('recap_confidence', { enum: ['high', 'medium', 'low'] }),
  recapSource: text('recap_source', { enum: ['chapters', 'audio', 'manual', 'shared', 'central'] }),
  introStart: real('intro_start'),
  introEnd: real('intro_end'),
  introConfidence: text('intro_confidence', { enum: ['high', 'medium', 'low'] }),
  creditsStart: real('credits_start'),
  creditsEnd: real('credits_end'),
  creditsConfidence: text('credits_confidence', { enum: ['high', 'medium', 'low'] }),
  /** Where each part was found: chapter markers, the picture, recurring audio or by hand. */
  introSource: text('intro_source', { enum: ['chapters', 'video', 'audio', 'manual', 'shared', 'central'] }),
  creditsSource: text('credits_source', { enum: ['chapters', 'video', 'audio', 'manual', 'shared', 'central'] }),
  postCreditsStart: real('post_credits_start'),
  postCreditsEnd: real('post_credits_end'),
  status: text('status', { enum: ['analyzed', 'error'] }).notNull(),
  error: text('error'),
  method: text('method', { enum: ['audio-fingerprint', 'automatic', 'manual'] }).notNull(),
  version: integer('version').notNull(),
  manual: integer('manual', { mode: 'boolean' }).notNull().default(false),
  detectedAt: integer('detected_at').notNull().default(now),
  /**
   * Shared detection (when on): pending = only this server found it so far, shared = another
   * server agrees, verified = three or more agree. Null: found here only (sharing off).
   */
  shareState: text('share_state', { enum: ['pending', 'shared', 'verified'] }),
});

/**
 * End credits of a movie: from its chapter markers or the picture of the closing part. Used to count
 * a movie as watched from where the credits start.
 */
export const movieSegments = sqliteTable('movie_segments', {
  movieId: integer('movie_id')
    .primaryKey()
    .references(() => movies.id, { onDelete: 'cascade' }),
  /** The file that was analysed; a different file (or size) means analyse again. */
  mediaFileId: integer('media_file_id').references(() => mediaFiles.id, { onDelete: 'set null' }),
  fileSize: integer('file_size'),
  creditsStart: real('credits_start'),
  creditsEnd: real('credits_end'),
  creditsConfidence: text('credits_confidence', { enum: ['high', 'medium', 'low'] }),
  creditsSource: text('credits_source', { enum: ['chapters', 'video', 'manual'] }),
  postCreditsStart: real('post_credits_start'),
  postCreditsEnd: real('post_credits_end'),
  status: text('status', { enum: ['analyzed', 'error'] }).notNull(),
  error: text('error'),
  version: integer('version').notNull(),
  /** Set by an administrator (Admin > Intros & credits): automatic detection leaves it alone. */
  manual: integer('manual', { mode: 'boolean' }).notNull().default(false),
  detectedAt: integer('detected_at').notNull().default(now),
});

/**
 * Shared detection profiles from vidalune.com (a season: timings servers agree on, fingerprints),
 * kept so detection works the same when vidalune.com cannot be reached.
 */
export const sharedDetectionCache = sqliteTable(
  'shared_detection_cache',
  {
    tmdbShow: integer('tmdb_show').notNull(),
    season: integer('season').notNull(),
    profile: text('profile').notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tmdbShow, t.season] })],
);

/**
 * What was read of an episode's audio (fingerprints) and file (chapters, credits in the picture),
 * so an interrupted analysis continues where it was instead of reading everything again. The whole
 * episode's fingerprint is only kept while the next episode may still need it for its recap.
 */
export const segmentFingerprints = sqliteTable('segment_fingerprints', {
  episodeId: integer('episode_id')
    .primaryKey()
    .references(() => episodes.id, { onDelete: 'cascade' }),
  mediaFileId: integer('media_file_id').notNull(),
  fileSize: integer('file_size').notNull(),
  /** Format of what is stored; another format is read again. */
  version: integer('version').notNull(),
  head: blob('head', { mode: 'buffer' }).notNull(),
  tail: blob('tail', { mode: 'buffer' }).notNull(),
  tailStart: real('tail_start').notNull(),
  full: blob('full', { mode: 'buffer' }),
  /** Chapters and credits in the picture, as found (JSON). */
  extras: text('extras'),
  createdAt: integer('created_at').notNull().default(now),
});

/**
 * Fingerprints of a season's confirmed intro or credits, so a newly added episode only has to be
 * compared with these instead of re-reading the whole season. A season can have several versions.
 */
export const segmentReferences = sqliteTable(
  'segment_references',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    showId: integer('show_id')
      .notNull()
      .references(() => shows.id, { onDelete: 'cascade' }),
    seasonNumber: integer('season_number').notNull(),
    kind: text('kind', { enum: ['intro', 'credits'] }).notNull(),
    words: blob('words', { mode: 'buffer' }).notNull(),
    version: integer('version').notNull(),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('segment_refs_season_idx').on(t.showId, t.seasonNumber, t.kind)],
);

/**
 * A viewer saying a recap, intro or credits is wrong ("Intro is not right"). One open report per
 * user, episode and part; resolved when an administrator corrects the episode, analyses it again or
 * marks the report done.
 */
export const segmentReports = sqliteTable(
  'segment_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['recap', 'intro', 'credits'] }).notNull(),
    problem: text('problem', { enum: ['starts-early', 'starts-late', 'ends-early', 'ends-late', 'not-there', 'missing'] }).notNull(),
    /** Where the viewer was in the episode, in seconds. */
    position: real('position'),
    createdAt: integer('created_at').notNull().default(now),
    resolvedAt: integer('resolved_at'),
  },
  (t) => [index('segment_reports_episode_idx').on(t.episodeId), index('segment_reports_user_idx').on(t.userId, t.createdAt)],
);

/**
 * One row per viewing (a stream from start to stop): the activity log and statistics. Titles and
 * file details are copied in, so history stays readable after media or users are removed.
 */
export const playbackSessions = sqliteTable(
  'playback_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    username: text('username').notNull(),
    kind: text('kind', { enum: ['movie', 'episode'] }).notNull(),
    movieId: integer('movie_id').references(() => movies.id, { onDelete: 'set null' }),
    episodeId: integer('episode_id').references(() => episodes.id, { onDelete: 'set null' }),
    showId: integer('show_id').references(() => shows.id, { onDelete: 'set null' }),
    mediaFileId: integer('media_file_id').references(() => mediaFiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    mode: text('mode', { enum: ['direct', 'remux', 'transcode'] }).notNull(),
    /** What the remux did with the audio, e.g. "AAC 5.1"; null = passed through. */
    audioConversion: text('audio_conversion'),
    container: text('container'),
    videoCodec: text('video_codec'),
    audioCodec: text('audio_codec'),
    width: integer('width'),
    height: integer('height'),
    bitrate: integer('bitrate'),
    device: text('device'),
    startedAt: integer('started_at').notNull(),
    /** Last sign of life; the session ended here when `endedAt` is set. */
    lastSeenAt: integer('last_seen_at').notNull(),
    endedAt: integer('ended_at'),
    /** Seconds actually played (pauses and seeking do not count). */
    watchedSec: integer('watched_sec').notNull().default(0),
    startPositionSec: integer('start_position_sec'),
    positionSec: integer('position_sec'),
    durationSec: integer('duration_sec'),
  },
  (t) => [index('playback_sessions_started_idx').on(t.startedAt), index('playback_sessions_user_idx').on(t.userId, t.startedAt)],
);

/**
 * Library clean-up: files an administrator chose to keep. A kept file is not suggested again until
 * it changes (another size means another file).
 */
export const cleanupDecisions = sqliteTable('cleanup_decisions', {
  mediaFileId: integer('media_file_id')
    .primaryKey()
    .references(() => mediaFiles.id, { onDelete: 'cascade' }),
  size: integer('size').notNull(),
  decidedBy: text('decided_by').notNull(),
  decidedAt: integer('decided_at').notNull().default(now),
});

/**
 * Library clean-up: files an administrator's own rule planned to delete. The file is deleted on
 * `dueAt` if it still matches the rule, is not kept and nobody is watching it; until then it can be
 * kept (which removes the plan). Deleting also needs the clean-up's "Allow deleting".
 */
export const cleanupPlanned = sqliteTable('cleanup_planned', {
  mediaFileId: integer('media_file_id')
    .primaryKey()
    .references(() => mediaFiles.id, { onDelete: 'cascade' }),
  ruleId: text('rule_id').notNull(),
  /** The file this plan is about (another size means another file). */
  size: integer('size').notNull(),
  plannedAt: integer('planned_at').notNull().default(now),
  dueAt: integer('due_at').notNull(),
});

/** Messages for administrators (planned deletions, failed backups, …), shown under the bell. */
export const adminNotifications = sqliteTable(
  'admin_notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    event: text('event').notNull(),
    /** Parameters for the message; it is written in the reader's language when read. */
    params: text('params').notNull().default('{}'),
    createdAt: integer('created_at').notNull().default(now),
    readAt: integer('read_at'),
  },
  (t) => [index('admin_notifications_created_idx').on(t.createdAt)],
);

/**
 * Invitations to use this server, made by an administrator (Admin → Users). Whoever accepts one on
 * vidalune.com gets a normal user here, with these libraries, the first time they open the server.
 */
export const invites = sqliteTable('invites', {
  /** Random; the account service knows the invitation by it. */
  id: text('id').primaryKey(),
  /** A name to recognise it by ("Lisa"). */
  label: text('label'),
  /** JSON array of library ids, or null for every library. */
  libraryIds: text('library_ids'),
  /** The link to hand out (only administrators see it). */
  url: text('url').notNull(),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull().default(now),
  expiresAt: integer('expires_at').notNull(),
  revokedAt: integer('revoked_at'),
  usedAt: integer('used_at'),
  /** The user made for whoever accepted it. */
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
});

/**
 * Requests made through Seerr from Vidalune: who asked for what, so everyone sees their own
 * requests and where they stand (the state is Seerr's, last seen).
 */
/**
 * Messages for one viewer (not only administrators): a title they asked for is on the server now, or
 * an administrator declined it (with why, when given). Kept 90 days.
 */
export const userNotices = sqliteTable(
  'user_notices',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['requestAvailable', 'requestDeclined'] }).notNull(),
    mediaType: text('media_type', { enum: ['movie', 'tv'] }).notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    title: text('title').notNull(),
    posterPath: text('poster_path'),
    reason: text('reason'),
    /** Of a show that is here now: JSON array of the season numbers that came (null: a movie, or not known). */
    seasons: text('seasons'),
    createdAt: integer('created_at').notNull().default(now),
    readAt: integer('read_at'),
  },
  (t) => [index('user_notices_user_idx').on(t.userId, t.createdAt)],
);

export const seerrRequests = sqliteTable(
  'seerr_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Seerr's own id of the request (null: made in Vidalune itself, without Seerr). */
    seerrId: integer('seerr_id'),
    /** Who handles it: Seerr, or Vidalune itself (approved ones go to Sonarr/Radarr). */
    via: text('via', { enum: ['seerr', 'vidalune'] }).notNull().default('seerr'),
    mediaType: text('media_type', { enum: ['movie', 'tv'] }).notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    /** Of a show sent to Sonarr: the TVDB id it was added with (TMDB does not always know it). */
    tvdbId: integer('tvdb_id'),
    title: text('title').notNull(),
    posterPath: text('poster_path'),
    /** Of a show: JSON array of the season numbers asked for (null: a movie, or not known). */
    seasons: text('seasons'),
    state: text('state').notNull(),
    /** Why sending it to Sonarr/Radarr failed (shown to administrators). */
    error: text('error'),
    /** Why an administrator declined it (optional; shown to whoever asked). */
    declineReason: text('decline_reason'),
    /** When whoever asked was told it is on the server (null: not yet). */
    toldAt: integer('told_at'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('seerr_requests_user_idx').on(t.userId, t.createdAt)],
);

/** Music: an artist (of an album, or of single tracks on it). One per name per library. */
export const musicArtists = sqliteTable(
  'music_artists',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    /** Lower-case name without extra spaces: "The Beatles" and "the beatles " are one artist. */
    key: text('key').notNull(),
    name: text('name').notNull(),
    sortName: text('sort_name').notNull(),
    /** MusicBrainz artist id (from the tags, or found by MusicBrainz when it is set up). */
    mbid: text('mbid'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('music_artists_key_idx').on(t.libraryId, t.key), index('music_artists_sort_idx').on(t.libraryId, t.sortName)],
);

/** Music: an album, by its album artist and title (a folder of loose tracks becomes one too). */
export const musicAlbums = sqliteTable(
  'music_albums',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    artistId: integer('artist_id')
      .notNull()
      .references(() => musicArtists.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    title: text('title').notNull(),
    sortTitle: text('sort_title').notNull(),
    year: integer('year'),
    genre: text('genre'),
    /** A picture next to the tracks (cover.jpg, folder.png, …), as a full path; null: none. */
    coverFile: text('cover_file'),
    /** A track with a picture inside it (used when there is no picture next to the tracks). */
    coverTrackId: integer('cover_track_id'),
    /** True when the album holds tracks by several artists (shown as such). */
    compilation: integer('compilation', { mode: 'boolean' }).notNull().default(false),
    /** MusicBrainz release group id (from the tags, or found by MusicBrainz when it is set up). */
    mbid: text('mbid'),
    /** A cover fetched from the Cover Art Archive (a file in the data folder), used when there is none of its own. */
    fetchedCover: text('fetched_cover'),
    /** When MusicBrainz was last asked about this album (null: not yet). */
    metadataCheckedAt: integer('metadata_checked_at'),
    addedAt: integer('added_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('music_albums_key_idx').on(t.libraryId, t.artistId, t.key),
    index('music_albums_sort_idx').on(t.libraryId, t.sortTitle),
    index('music_albums_added_idx').on(t.libraryId, t.addedAt),
  ],
);

/** Music: one audio file. */
export const musicTracks = sqliteTable(
  'music_tracks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    albumId: integer('album_id')
      .notNull()
      .references(() => musicAlbums.id, { onDelete: 'cascade' }),
    /** The track's own artist (can differ from the album's on a compilation or with a guest). */
    artistId: integer('artist_id')
      .notNull()
      .references(() => musicArtists.id, { onDelete: 'cascade' }),
    /** The artist as the tags write it ("Lunar Avenue feat. Mira K."). */
    artistName: text('artist_name').notNull(),
    title: text('title').notNull(),
    disc: integer('disc'),
    number: integer('number'),
    year: integer('year'),
    genre: text('genre'),
    durationSec: real('duration_sec'),
    path: text('path').notNull().unique(),
    size: integer('size').notNull(),
    mtimeMs: integer('mtime_ms').notNull(),
    codec: text('codec'),
    container: text('container'),
    bitrate: integer('bitrate'),
    sampleRate: integer('sample_rate'),
    bitDepth: integer('bit_depth'),
    channels: integer('channels'),
    hasPicture: integer('has_picture', { mode: 'boolean' }).notNull().default(false),
    probeError: text('probe_error'),
    addedAt: integer('added_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('music_tracks_album_idx').on(t.albumId, t.disc, t.number),
    index('music_tracks_artist_idx').on(t.artistId),
    index('music_tracks_library_idx').on(t.libraryId),
  ],
);

/** Favourite tracks, albums and artists, per profile. */
export const musicFavorites = sqliteTable(
  'music_favorites',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['track', 'album', 'artist'] }).notNull(),
    itemId: integer('item_id').notNull(),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.itemId] })],
);

/** What a profile listened to (one row per track per profile, the last time it played). */
export const musicPlays = sqliteTable(
  'music_plays',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    trackId: integer('track_id')
      .notNull()
      .references(() => musicTracks.id, { onDelete: 'cascade' }),
    count: integer('count').notNull().default(1),
    playedAt: integer('played_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.trackId] }), index('music_plays_recent_idx').on(t.userId, t.playedAt)],
);

/**
 * Music asked for by a viewer: an album (a MusicBrainz release group), sent to Lidarr once an
 * administrator approved it (an administrator's own, and everyone's with "approve straight away", go at once).
 */
export const musicRequests = sqliteTable(
  'music_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** MusicBrainz release group id: what Lidarr calls the album's foreign id. */
    mbid: text('mbid').notNull(),
    artistMbid: text('artist_mbid').notNull(),
    title: text('title').notNull(),
    artist: text('artist').notNull(),
    year: integer('year'),
    /** The cover Lidarr gave (an https address of the Cover Art Archive or Lidarr's metadata), or null. */
    cover: text('cover'),
    state: text('state', { enum: ['pending', 'approved', 'available', 'declined', 'failed'] }).notNull(),
    /** Why sending it to Lidarr failed (shown to administrators). */
    error: text('error'),
    declineReason: text('decline_reason'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('music_requests_user_idx').on(t.userId, t.createdAt), index('music_requests_mbid_idx').on(t.mbid)],
);

/**
 * Artists ListenBrainz says are like an artist (both by MusicBrainz id), kept so the radio and the
 * discovery of new music ask ListenBrainz about an artist at most once a month.
 */
export const musicSimilarArtists = sqliteTable(
  'music_similar_artists',
  {
    artistMbid: text('artist_mbid').notNull(),
    similarMbid: text('similar_mbid').notNull(),
    name: text('name').notNull(),
    /** ListenBrainz's own score: higher is more alike. */
    score: integer('score').notNull(),
  },
  (t) => [primaryKey({ columns: [t.artistMbid, t.similarMbid] })],
);

/** When ListenBrainz was last asked about an artist (also when it knew no similar artists). */
export const musicSimilarChecked = sqliteTable('music_similar_checked', {
  artistMbid: text('artist_mbid').primaryKey(),
  checkedAt: integer('checked_at').notNull(),
});

/**
 * Artists like the ones listened to here that are not on the server yet, with one album of theirs:
 * suggested to administrators, or sent to Lidarr straight away (with a limit per week).
 */
export const musicDiscoveries = sqliteTable(
  'music_discoveries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    artistMbid: text('artist_mbid').notNull().unique(),
    artist: text('artist').notNull(),
    /** The artists here it is like ("Nina Low, Lunar Avenue"). */
    because: text('because').notNull(),
    score: real('score').notNull(),
    /** The album Lidarr would fetch (a MusicBrainz release group id); null when Lidarr knew none. */
    albumMbid: text('album_mbid'),
    title: text('title'),
    year: integer('year'),
    cover: text('cover'),
    state: text('state', { enum: ['suggested', 'sent', 'dismissed', 'failed', 'none'] }).notNull(),
    error: text('error'),
    sentAt: integer('sent_at'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('music_discoveries_state_idx').on(t.state, t.score)],
);
