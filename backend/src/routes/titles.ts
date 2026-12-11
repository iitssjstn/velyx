import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin } from '../app.js';
import { episodes, libraries, mediaFiles, movies, seerrRequests, shows } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { requestLanguage } from '../i18n/index.js';
import { deleteFiles } from '../services/cleanup.js';
import { removeCopiesBeside } from '../services/optimized-copy.js';
import { resolveMediaPath } from '../services/paths.js';

const deleteBody = z
  .object({
    type: z.enum(['movie', 'show']),
    id: z.number().int().positive(),
    /** Only this season of a show. */
    season: z.number().int().min(0).max(10_000).optional(),
    /** Only this episode of a show (its id in Vidalune). */
    episode: z.number().int().positive().optional(),
    confirm: z.literal(true),
  })
  .strict();

/**
 * An administrator deletes a movie, a show, one season or one episode of it from the title's own page (website,
 * phone and TV, in the ⋯ menu). Always allowed for an administrator, also with deleting turned off
 * in Clean-up. With Radarr or Sonarr connected the title goes there too (or the season is no longer
 * looked for), so it is not downloaded again. Its request (in Seerr and in Vidalune's own list) goes
 * too, so it can always be requested again.
 */
export async function titleRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  app.post('/api/admin/titles/delete', { preHandler: requireAdmin }, async (request) => {
    const body = deleteBody.parse(request.body);
    const lang = requestLanguage(request);
    const movie = body.type === 'movie' ? db.select().from(movies).where(eq(movies.id, body.id)).get() : undefined;
    const show = body.type === 'show' ? db.select().from(shows).where(eq(shows.id, body.id)).get() : undefined;
    if (!movie && !show) throw new HttpError(404, body.type === 'movie' ? 'Movie not found.' : 'Show not found.');
    if (movie && (body.season !== undefined || body.episode !== undefined)) throw new HttpError(400, 'A movie has no seasons or episodes.');
    if (body.season !== undefined && body.episode !== undefined) throw new HttpError(400, 'Choose a season or an episode, not both.');
    const episode = body.episode === undefined ? undefined : db.select().from(episodes).where(and(eq(episodes.id, body.episode), eq(episodes.showId, body.id))).get();
    if (body.episode !== undefined && !episode) throw new HttpError(404, 'Episode not found.');

    const fileRows = movie
      ? db.select().from(mediaFiles).where(eq(mediaFiles.movieId, movie.id)).all()
      : (() => {
          const eps = db
            .select({ id: episodes.id })
            .from(episodes)
            .where(
              episode
                ? eq(episodes.id, episode.id)
                : body.season === undefined
                  ? eq(episodes.showId, show!.id)
                  : and(eq(episodes.showId, show!.id), eq(episodes.seasonNumber, body.season)),
            )
            .all()
            .map((e) => e.id);
          return eps.length ? db.select().from(mediaFiles).where(inArray(mediaFiles.episodeId, eps)).all() : [];
        })();
    const title = movie ?? show!;
    if (!fileRows.length) throw new HttpError(409, 'There are no files to delete.');
    // Never pull a file away from under someone who is watching it.
    const playing = new Set(ctx.streams.active().map((s) => s.mediaFileId));
    if (fileRows.some((f) => playing.has(f.id))) throw new HttpError(409, 'Someone is watching this right now. Try again when they stopped.');

    // Radarr/Sonarr first: when that fails, nothing is deleted (it would download it again).
    const service = movie ? 'radarr' : 'sonarr';
    let via: 'radarr' | 'sonarr' | null = null;
    if (ctx.arr.configured(service)) {
      const item = await ctx.arr.findItem(service, { tmdbId: title.tmdbId, tvdbId: show?.tvdbId ?? null });
      if (item) {
        if (episode) await ctx.arr.unmonitorEpisodes(item.id, (season, number) => season === episode.seasonNumber && number === episode.episodeNumber);
        else if (body.season === undefined) await ctx.arr.remove(service, item.id, true);
        else await ctx.arr.unmonitorEpisodes(item.id, (season) => season === body.season);
        via = service;
      }
    }

    // What Radarr/Sonarr already deleted counts as deleted; the rest Vidalune deletes itself.
    const root = new Map(db.select({ id: libraries.id, path: libraries.path }).from(libraries).all().map((l) => [l.id, l.path]));
    const gone = fileRows.filter((f) => {
      const abs = resolveMediaPath(root.get(f.libraryId) ?? '', f.path);
      return abs !== null && !fs.existsSync(abs);
    });
    removeCopiesBeside(db, gone.map((f) => f.id));
    const goneIds = new Set(gone.map((f) => f.id));
    const results = deleteFiles(db, fileRows.filter((f) => !goneIds.has(f.id)).map((f) => f.id), null, lang);
    const deleted = gone.length + results.filter((r) => r.ok).length;
    const size = [...gone, ...fileRows.filter((f) => results.some((r) => r.ok && r.fileId === f.id))].reduce((n, f) => n + f.size, 0);
    const failed = results.filter((r) => !r.ok).map((r) => ({ path: r.path, error: r.error }));

    // The request goes, so the title (or season) can be requested again. Seerr away: deleting still
    // counts; Vidalune clears Seerr's record anyway when someone requests it again. One episode
    // leaves the request alone: the rest of its season is still here.
    const mediaType = movie ? 'movie' : 'tv';
    let seerrRequest: 'cleared' | 'failed' | null = null;
    if (title.tmdbId && !episode) {
      db.delete(seerrRequests).where(and(eq(seerrRequests.mediaType, mediaType), eq(seerrRequests.tmdbId, title.tmdbId))).run();
      if (ctx.seerr.configured()) {
        try {
          if (await ctx.seerr.forgetDeleted(mediaType, title.tmdbId)) seerrRequest = 'cleared';
        } catch {
          seerrRequest = 'failed';
        }
      }
    }

    const code = episode ? `S${String(episode.seasonNumber).padStart(2, '0')}E${String(episode.episodeNumber).padStart(2, '0')}` : null;
    const name = `${title.title}${code ? ` · ${code}` : body.season !== undefined ? ` · Season ${body.season}` : ''}`;
    ctx.audit.record('title.deleted', {
      actor: request.user,
      ip: request.ip,
      target: name,
      detail: `${deleted} file(s), ${(size / 1024 ** 3).toFixed(2)} GB${via ? `, also removed in ${via === 'radarr' ? 'Radarr' : 'Sonarr'}` : ''}${seerrRequest === 'cleared' ? ', request removed in Seerr' : ''}${failed.length ? `, ${failed.length} failed` : ''}`,
    });
    // A normal scan then removes the title from the library (and keeps its watch history aside).
    for (const libraryId of new Set(fileRows.map((f) => f.libraryId))) ctx.scans.enqueue(libraryId);
    return { deleted, failed, via, request: seerrRequest };
  });
}
