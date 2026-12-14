import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, count, desc, eq, inArray, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireUser } from '../app.js';
import { libraries, musicAlbums, musicArtists, musicFavorites, musicPlays, musicTracks } from '../db/schema.js';
import { scopeCondition } from '../services/access.js';
import { directEndpoints, makeRemoteGate } from '../services/direct-endpoints.js';
import { signPlaybackJwt, playbackJwtExpiresAt } from '../services/cast.js';
import { resolveMediaPath } from '../services/paths.js';
import { serveBytes } from '../playback/direct-play.js';
import { LOCAL_ONLY } from '../playback/local-input.js';
import { HttpError, notFound, parseId } from '../http-error.js';
import { createLogger } from '../logger.js';

const log = createLogger('music');

/** Codecs every browser plays as they are (anything else is converted to AAC while it plays). */
const DIRECT_CODECS = new Set(['mp3', 'aac', 'flac', 'opus', 'vorbis', 'pcm_s16le', 'pcm_s24le']);
const DIRECT_CONTAINERS = new Set(['mp3', 'flac', 'ogg', 'wav', 'mov', 'mp4', 'm4a', 'aac', 'adts', 'webm', 'matroska']);
const LOSSLESS = new Set(['flac', 'alac', 'wavpack', 'ape', 'tta']);

const listQuery = z
  .object({
    q: z.string().trim().max(200).optional(),
    sort: z.enum(['title', 'artist', 'year', 'added']).default('title'),
    artistId: z.coerce.number().int().positive().optional(),
    favorites: z.enum(['1']).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();
const simpleQuery = z
  .object({
    q: z.string().trim().max(200).optional(),
    favorites: z.enum(['1']).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();
const streamQuery = z
  .object({
    /** aac: converted while it plays (for a browser that cannot play the file as it is). */
    format: z.enum(['aac']).optional(),
    /** Seconds into the track to start a converted stream at (seeking). */
    start: z.coerce.number().min(0).max(86_400).optional(),
    cast: z.string().max(2048).optional(),
  })
  .strict();
const favoriteParams = z.object({ kind: z.enum(['track', 'album', 'artist']), id: z.coerce.number().int().positive() }).strict();
const playBody = z.object({ trackId: z.number().int().positive() }).strict();

/** `like` with the user's text taken literally. */
function contains(column: SQLWrapper, text: string): SQL {
  const escaped = text.replace(/[\\%_]/g, (c) => `\\${c}`);
  return sql`${column} LIKE ${`%${escaped}%`} ESCAPE '\\'`;
}

function lossless(codec: string | null): boolean {
  return !!codec && (LOSSLESS.has(codec) || codec.startsWith('pcm_'));
}

/** Music: browsing albums, artists and tracks, and playing them, per profile. */
export async function musicRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  const coverDir = path.join(ctx.config.cacheDir, 'music-covers');

  /**
   * The music libraries this profile may open, as a condition on a library column. A kids profile
   * sees no music: tracks carry no age rating.
   */
  function scope(request: FastifyRequest, column: SQLWrapper): SQL | undefined {
    const s = ctx.access.scope(request.user!);
    if (s.maxAge != null) return sql`0`;
    return scopeCondition({ ...s, maxAge: null }, column);
  }

  function favoriteIds(request: FastifyRequest, kind: 'track' | 'album' | 'artist'): Set<number> {
    return new Set(
      db
        .select({ id: musicFavorites.itemId })
        .from(musicFavorites)
        .where(and(eq(musicFavorites.userId, request.user!.id), eq(musicFavorites.kind, kind)))
        .all()
        .map((r) => r.id),
    );
  }

  const coverUrl = (album: { id: number; coverFile: string | null; coverTrackId: number | null; fetchedCover?: string | null }) =>
    album.coverFile || album.coverTrackId || album.fetchedCover ? `/api/music/albums/${album.id}/cover` : null;

  function albumCards(request: FastifyRequest, where: SQL | undefined, order: SQL[], limit: number, offset: number) {
    const favs = favoriteIds(request, 'album');
    const rows = db
      .select({
        id: musicAlbums.id,
        title: musicAlbums.title,
        year: musicAlbums.year,
        compilation: musicAlbums.compilation,
        coverFile: musicAlbums.coverFile,
        coverTrackId: musicAlbums.coverTrackId,
        fetchedCover: musicAlbums.fetchedCover,
        artistId: musicArtists.id,
        artist: musicArtists.name,
        addedAt: musicAlbums.addedAt,
        tracks: sql<number>`(select count(*) from music_tracks t where t.album_id = ${musicAlbums.id})`,
      })
      .from(musicAlbums)
      .innerJoin(musicArtists, eq(musicArtists.id, musicAlbums.artistId))
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset(offset)
      .all();
    return rows.map(({ coverFile, coverTrackId, fetchedCover, ...r }) => ({ ...r, tracks: Number(r.tracks), cover: coverUrl({ id: r.id, coverFile, coverTrackId, fetchedCover }), favorite: favs.has(r.id) }));
  }

  const trackSelect = {
    id: musicTracks.id,
    title: musicTracks.title,
    artist: musicTracks.artistName,
    artistId: musicTracks.artistId,
    albumId: musicTracks.albumId,
    album: musicAlbums.title,
    albumCoverFile: musicAlbums.coverFile,
    albumCoverTrackId: musicAlbums.coverTrackId,
    albumFetchedCover: musicAlbums.fetchedCover,
    disc: musicTracks.disc,
    number: musicTracks.number,
    durationSec: musicTracks.durationSec,
    codec: musicTracks.codec,
    bitDepth: musicTracks.bitDepth,
    sampleRate: musicTracks.sampleRate,
    probeError: musicTracks.probeError,
  };
  type TrackRow = { [K in keyof typeof trackSelect]: (typeof trackSelect)[K]['_']['data'] | null };
  function trackView(row: TrackRow, favs: Set<number>) {
    const { albumCoverFile, albumCoverTrackId, albumFetchedCover, probeError, ...rest } = row;
    return {
      ...rest,
      lossless: lossless(row.codec),
      cover: coverUrl({ id: row.albumId!, coverFile: albumCoverFile, coverTrackId: albumCoverTrackId, fetchedCover: albumFetchedCover }),
      playable: !probeError,
      favorite: favs.has(row.id!),
    };
  }

  function loadTrack(request: FastifyRequest, id: number) {
    const row = db
      .select({ track: musicTracks, root: libraries.path })
      .from(musicTracks)
      .innerJoin(libraries, eq(libraries.id, musicTracks.libraryId))
      .where(and(eq(musicTracks.id, id), scope(request, musicTracks.libraryId)))
      .get();
    if (!row) throw notFound('Track');
    return row;
  }

  // ------------------------------------------------------------------ overview
  app.get('/api/music', { preHandler: requireUser }, async (request) => {
    const where = scope(request, musicAlbums.libraryId);
    const albums = db.select({ n: count() }).from(musicAlbums).where(where).get()!.n;
    const artists = db.select({ n: count() }).from(musicArtists).where(scope(request, musicArtists.libraryId)).get()!.n;
    const tracks = db.select({ n: count() }).from(musicTracks).where(scope(request, musicTracks.libraryId)).get()!.n;
    if (!albums) return { enabled: false, albums: 0, artists: 0, tracks: 0, recentlyAdded: [], recentlyPlayed: [] };
    const recentlyAdded = albumCards(request, where, [desc(musicAlbums.addedAt), desc(musicAlbums.id)], 20, 0);
    // The albums this profile played last, newest first.
    const played = db
      .select({ albumId: musicTracks.albumId, at: sql<number>`max(${musicPlays.playedAt})` })
      .from(musicPlays)
      .innerJoin(musicTracks, eq(musicTracks.id, musicPlays.trackId))
      .where(and(eq(musicPlays.userId, request.user!.id), scope(request, musicTracks.libraryId)))
      .groupBy(musicTracks.albumId)
      .orderBy(desc(sql`max(${musicPlays.playedAt})`))
      .limit(12)
      .all();
    const order = new Map(played.map((p, i) => [p.albumId, i]));
    const recentlyPlayed = played.length
      ? albumCards(request, inArray(musicAlbums.id, [...order.keys()]), [asc(musicAlbums.id)], 12, 0).sort((a, b) => order.get(a.id)! - order.get(b.id)!)
      : [];
    return { enabled: true, albums, artists, tracks, recentlyAdded, recentlyPlayed };
  });

  // ------------------------------------------------------------------ albums
  app.get('/api/music/albums', { preHandler: requireUser }, async (request) => {
    const q = listQuery.safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Invalid request.');
    const { sort, limit, offset } = q.data;
    const conditions: (SQL | undefined)[] = [scope(request, musicAlbums.libraryId)];
    if (q.data.q) conditions.push(or(contains(musicAlbums.title, q.data.q), contains(musicArtists.name, q.data.q)));
    if (q.data.artistId) conditions.push(eq(musicAlbums.artistId, q.data.artistId));
    if (q.data.favorites) {
      const favs = [...favoriteIds(request, 'album')];
      conditions.push(favs.length ? inArray(musicAlbums.id, favs) : sql`0`);
    }
    const where = and(...conditions);
    const order =
      sort === 'added' ? [desc(musicAlbums.addedAt), desc(musicAlbums.id)]
      : sort === 'year' ? [sql`${musicAlbums.year} is null`, desc(musicAlbums.year), asc(musicAlbums.sortTitle)]
      : sort === 'artist' ? [asc(musicArtists.sortName), asc(musicAlbums.year), asc(musicAlbums.sortTitle)]
      : [asc(musicAlbums.sortTitle), asc(musicAlbums.id)];
    const total = db.select({ n: count() }).from(musicAlbums).innerJoin(musicArtists, eq(musicArtists.id, musicAlbums.artistId)).where(where).get()!.n;
    return { items: albumCards(request, where, order, limit, offset), total };
  });

  app.get<{ Params: { id: string } }>('/api/music/albums/:id', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const [album] = albumCards(request, and(eq(musicAlbums.id, id), scope(request, musicAlbums.libraryId)), [asc(musicAlbums.id)], 1, 0);
    if (!album) throw notFound('Album');
    const extra = db.select({ genre: musicAlbums.genre }).from(musicAlbums).where(eq(musicAlbums.id, id)).get();
    const favs = favoriteIds(request, 'track');
    const tracks = db
      .select(trackSelect)
      .from(musicTracks)
      .innerJoin(musicAlbums, eq(musicAlbums.id, musicTracks.albumId))
      .where(eq(musicTracks.albumId, id))
      .orderBy(sql`coalesce(${musicTracks.disc}, 1)`, sql`${musicTracks.number} is null`, asc(musicTracks.number), asc(musicTracks.title))
      .all()
      .map((t) => trackView(t, favs));
    const durationSec = tracks.reduce((sum, t) => sum + (t.durationSec ?? 0), 0);
    const discs = new Set(tracks.map((t) => t.disc ?? 1)).size;
    return { ...album, genre: extra?.genre ?? null, durationSec, discs, tracks };
  });

  /** The album's picture: the one next to its tracks, else the one inside a track (made once, kept in the cache), else a fetched one. */
  app.get<{ Params: { id: string } }>('/api/music/albums/:id/cover', { preHandler: requireUser }, async (request, reply) => {
    const id = parseId(request.params.id);
    const row = db
      .select({ album: musicAlbums, root: libraries.path })
      .from(musicAlbums)
      .innerJoin(libraries, eq(libraries.id, musicAlbums.libraryId))
      .where(and(eq(musicAlbums.id, id), scope(request, musicAlbums.libraryId)))
      .get();
    if (!row) throw notFound('Album');
    reply.header('Cache-Control', 'private, max-age=86400');
    if (row.album.coverFile) {
      const file = resolveMediaPath(row.root, row.album.coverFile);
      if (file) return serveBytes(request, reply, file);
    }
    if (!row.album.coverTrackId) {
      // One fetched from the Cover Art Archive (MusicBrainz, when the administrator set it up).
      if (row.album.fetchedCover && fs.existsSync(row.album.fetchedCover)) return serveBytes(request, reply, row.album.fetchedCover);
      throw notFound('Cover');
    }
    const track = db.select({ path: musicTracks.path, mtimeMs: musicTracks.mtimeMs }).from(musicTracks).where(eq(musicTracks.id, row.album.coverTrackId)).get();
    const source = track ? resolveMediaPath(row.root, track.path) : null;
    if (!track || !source) throw notFound('Cover');
    const out = path.join(coverDir, `${id}-${row.album.coverTrackId}-${Math.floor(track.mtimeMs)}.jpg`);
    if (!fs.existsSync(out)) {
      await fs.promises.mkdir(coverDir, { recursive: true });
      const ok = await extractPicture(source, out);
      if (!ok) throw notFound('Cover');
    }
    return serveBytes(request, reply, out);
  });

  function extractPicture(source: string, out: string): Promise<boolean> {
    const partial = `${out}.partial.jpg`;
    return new Promise((resolve) => {
      const child = spawn(
        ctx.config.ffmpegPath,
        ['-hide_banner', '-loglevel', 'error', '-y', ...LOCAL_ONLY, '-i', source, '-map', '0:v:0', '-frames:v', '1', '-vf', "scale='min(800,iw)':-2", '-c:v', 'mjpeg', '-f', 'image2', partial],
        { stdio: ['ignore', 'ignore', 'pipe'] },
      );
      let stderr = '';
      child.stderr.on('data', (c: Buffer) => {
        if (stderr.length < 2000) stderr += c.toString();
      });
      const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
      child.on('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0 && fs.existsSync(partial)) {
          fs.renameSync(partial, out);
          resolve(true);
        } else {
          if (stderr) log.warn(`Could not read the picture in ${source}: ${stderr.trim()}`);
          fs.rmSync(partial, { force: true });
          resolve(false);
        }
      });
    });
  }

  // ------------------------------------------------------------------ artists
  app.get('/api/music/artists', { preHandler: requireUser }, async (request) => {
    const q = simpleQuery.safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Invalid request.');
    const favs = favoriteIds(request, 'artist');
    // Only artists with albums of their own (a guest on one track is found through search on tracks).
    const conditions: (SQL | undefined)[] = [scope(request, musicArtists.libraryId), sql`exists (select 1 from music_albums a where a.artist_id = ${musicArtists.id})`];
    if (q.data.q) conditions.push(contains(musicArtists.name, q.data.q));
    if (q.data.favorites) conditions.push(favs.size ? inArray(musicArtists.id, [...favs]) : sql`0`);
    const where = and(...conditions);
    const total = db.select({ n: count() }).from(musicArtists).where(where).get()!.n;
    const rows = db
      .select({
        id: musicArtists.id,
        name: musicArtists.name,
        albums: sql<number>`(select count(*) from music_albums a where a.artist_id = ${musicArtists.id})`,
        coverAlbumId: sql<number | null>`(select a.id from music_albums a where a.artist_id = ${musicArtists.id} and (a.cover_file is not null or a.cover_track_id is not null or a.fetched_cover is not null) order by a.year desc limit 1)`,
      })
      .from(musicArtists)
      .where(where)
      .orderBy(asc(musicArtists.sortName))
      .limit(q.data.limit)
      .offset(q.data.offset)
      .all();
    return {
      items: rows.map((r) => ({ id: r.id, name: r.name, albums: Number(r.albums), cover: r.coverAlbumId ? `/api/music/albums/${r.coverAlbumId}/cover` : null, favorite: favs.has(r.id) })),
      total,
    };
  });

  app.get<{ Params: { id: string } }>('/api/music/artists/:id', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const artist = db.select().from(musicArtists).where(and(eq(musicArtists.id, id), scope(request, musicArtists.libraryId))).get();
    if (!artist) throw notFound('Artist');
    const albums = albumCards(request, eq(musicAlbums.artistId, id), [sql`${musicAlbums.year} is null`, desc(musicAlbums.year), asc(musicAlbums.sortTitle)], 500, 0);
    // Albums by someone else with a track of theirs (a compilation, a guest appearance).
    const appearsOn = albumCards(
      request,
      and(sql`${musicAlbums.artistId} <> ${id}`, sql`exists (select 1 from music_tracks t where t.album_id = ${musicAlbums.id} and t.artist_id = ${id})`),
      [desc(musicAlbums.year), asc(musicAlbums.sortTitle)],
      100,
      0,
    );
    // Their tracks this profile played most, else their first tracks.
    const favs = favoriteIds(request, 'track');
    const top = db
      .select(trackSelect)
      .from(musicTracks)
      .innerJoin(musicAlbums, eq(musicAlbums.id, musicTracks.albumId))
      .leftJoin(musicPlays, and(eq(musicPlays.trackId, musicTracks.id), eq(musicPlays.userId, request.user!.id)))
      .where(eq(musicTracks.artistId, id))
      .orderBy(desc(sql`coalesce(${musicPlays.count}, 0)`), desc(musicAlbums.year), asc(musicTracks.number))
      .limit(10)
      .all()
      .map((t) => trackView(t, favs));
    const cover = albums.find((a) => a.cover)?.cover ?? null;
    return { id: artist.id, name: artist.name, cover, favorite: favoriteIds(request, 'artist').has(id), albums, appearsOn, topTracks: top };
  });

  // ------------------------------------------------------------------ tracks
  app.get('/api/music/tracks', { preHandler: requireUser }, async (request) => {
    const q = simpleQuery.safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Invalid request.');
    const favs = favoriteIds(request, 'track');
    const conditions: (SQL | undefined)[] = [scope(request, musicTracks.libraryId)];
    if (q.data.q) conditions.push(or(contains(musicTracks.title, q.data.q), contains(musicTracks.artistName, q.data.q), contains(musicAlbums.title, q.data.q)));
    if (q.data.favorites) conditions.push(favs.size ? inArray(musicTracks.id, [...favs]) : sql`0`);
    const where = and(...conditions);
    const total = db.select({ n: count() }).from(musicTracks).innerJoin(musicAlbums, eq(musicAlbums.id, musicTracks.albumId)).where(where).get()!.n;
    const items = db
      .select(trackSelect)
      .from(musicTracks)
      .innerJoin(musicAlbums, eq(musicAlbums.id, musicTracks.albumId))
      .where(where)
      .orderBy(asc(musicTracks.title), asc(musicTracks.id))
      .limit(q.data.limit)
      .offset(q.data.offset)
      .all()
      .map((t) => trackView(t, favs));
    return { items, total };
  });

  /** How to play a track: as it is or converted, and the server's own addresses to fetch it from. */
  app.get<{ Params: { id: string } }>('/api/music/tracks/:id/playback', { preHandler: requireUser }, async (request) => {
    const id = parseId(request.params.id);
    const { track } = loadTrack(request, id);
    if (track.probeError) throw new HttpError(409, 'This file cannot be read: it is empty or damaged. Download or copy it again, then scan the library.');
    const direct = !!track.codec && DIRECT_CODECS.has(track.codec) && (!track.container || track.container.split(',').some((c) => DIRECT_CONTAINERS.has(c)));
    const { endpoints, atHome } = directEndpoints(ctx, request);
    const directPlayback = endpoints.length
      ? {
          endpoints,
          atHome,
          token: await signPlaybackJwt(ctx.config.sessionSecret, {
            userId: request.user!.id,
            fileId: 0,
            trackId: track.id,
            expiresAt: playbackJwtExpiresAt(track.durationSec),
            artwork: false,
            ...castChainOf(request),
          }),
        }
      : undefined;
    return {
      trackId: track.id,
      direct,
      streamUrl: `/api/music/tracks/${track.id}/stream${direct ? '' : '?format=aac'}`,
      durationSec: track.durationSec,
      ...(directPlayback ? { directPlayback } : {}),
    };
  });

  function castChainOf(request: FastifyRequest): { sid: string; root: number } {
    if (request.castChain) return request.castChain;
    if (!request.sessionToken) throw new HttpError(401, 'Sign in first.');
    return { sid: ctx.sessions.publicIdOf(request.sessionToken), root: Date.now() };
  }

  const stream = async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const id = parseId(request.params.id);
    // A token opens its own track only (checked when it was read); a signed-in viewer their libraries.
    if (request.castFile !== null || (request.castTrack !== null && request.castTrack !== id)) throw notFound('Track');
    const q = streamQuery.safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Invalid request.');
    const { track, root } = loadTrack(request, id);
    const file = resolveMediaPath(root, track.path);
    if (!file) throw new HttpError(404, 'Media file is no longer available. Try rescanning the library.');
    if (q.data.format !== 'aac') return serveBytes(request, reply, file);
    reply.header('Content-Type', 'audio/aac');
    reply.header('Accept-Ranges', 'none');
    reply.header('Cache-Control', 'no-store');
    if (request.method === 'HEAD') return reply.code(200).send();
    const args = ['-hide_banner', '-loglevel', 'error', ...(q.data.start ? ['-ss', String(q.data.start)] : []), ...LOCAL_ONLY, '-i', file, '-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', '256k', '-ac', '2', '-f', 'adts', 'pipe:1'];
    const child = spawn(ctx.config.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => {
      if (stderr.length < 2000) stderr += c.toString();
    });
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    request.raw.on('close', stop);
    child.on('close', (code, signal) => {
      if (code && signal === null) log.warn(`FFmpeg exited with code ${code} for ${file}: ${stderr.trim()}`);
    });
    child.on('error', (err) => log.error(`Could not start FFmpeg (${ctx.config.ffmpegPath}): ${err.message}`));
    return reply.code(200).send(child.stdout);
  };
  // GET and HEAD share one handler (Fastify's own HEAD route would reset Content-Length to 0).
  app.route<{ Params: { id: string } }>({ method: ['GET', 'HEAD'], url: '/api/music/tracks/:id/stream', preHandler: [requireUser, makeRemoteGate(ctx)], handler: stream });

  // ------------------------------------------------------------------ listening, favourites
  /** A track played (sent once it has played a while): for "recently played" and an artist's most played. */
  app.post('/api/music/plays', { preHandler: requireUser }, async (request) => {
    const body = playBody.safeParse(request.body);
    if (!body.success) throw new HttpError(400, 'Invalid request.');
    loadTrack(request, body.data.trackId);
    const at = Date.now();
    db.insert(musicPlays)
      .values({ userId: request.user!.id, trackId: body.data.trackId, count: 1, playedAt: at })
      .onConflictDoUpdate({ target: [musicPlays.userId, musicPlays.trackId], set: { count: sql`${musicPlays.count} + 1`, playedAt: at } })
      .run();
    return { ok: true };
  });

  function assertVisible(request: FastifyRequest, kind: 'track' | 'album' | 'artist', id: number) {
    const found =
      kind === 'track' ? db.select({ id: musicTracks.id }).from(musicTracks).where(and(eq(musicTracks.id, id), scope(request, musicTracks.libraryId))).get()
      : kind === 'album' ? db.select({ id: musicAlbums.id }).from(musicAlbums).where(and(eq(musicAlbums.id, id), scope(request, musicAlbums.libraryId))).get()
      : db.select({ id: musicArtists.id }).from(musicArtists).where(and(eq(musicArtists.id, id), scope(request, musicArtists.libraryId))).get();
    if (!found) throw notFound(kind === 'track' ? 'Track' : kind === 'album' ? 'Album' : 'Artist');
  }

  app.put<{ Params: { kind: string; id: string } }>('/api/music/favorites/:kind/:id', { preHandler: requireUser }, async (request) => {
    const p = favoriteParams.safeParse(request.params);
    if (!p.success) throw new HttpError(400, 'Invalid request.');
    assertVisible(request, p.data.kind, p.data.id);
    db.insert(musicFavorites).values({ userId: request.user!.id, kind: p.data.kind, itemId: p.data.id }).onConflictDoNothing().run();
    return { favorite: true };
  });

  app.delete<{ Params: { kind: string; id: string } }>('/api/music/favorites/:kind/:id', { preHandler: requireUser }, async (request) => {
    const p = favoriteParams.safeParse(request.params);
    if (!p.success) throw new HttpError(400, 'Invalid request.');
    db.delete(musicFavorites).where(and(eq(musicFavorites.userId, request.user!.id), eq(musicFavorites.kind, p.data.kind), eq(musicFavorites.itemId, p.data.id))).run();
    return { favorite: false };
  });
}
