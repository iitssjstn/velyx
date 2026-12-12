import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin, requireUser } from '../app.js';
import { accountOf, type SessionUser } from '../auth/sessions.js';
import { mediaFiles, subtitles } from '../db/schema.js';
import { HttpError, notFound, parseId } from '../http-error.js';
import { canSeeFile } from '../services/access.js';
import { normalizeArrUrl } from '../services/arr.js';
import { baseName, type ImproveJob } from '../services/bazarr.js';
import { languageName } from '../services/parser.js';
import { sameOrigin } from './arr.js';

const configBody = z.object({ url: z.string().trim().max(300), apiKey: z.string().trim().min(8).max(200).optional() }).strict();
const language = z.string().trim().regex(/^[a-z]{2,3}(-[a-z]{2,4})?$/i).max(10);
const improveBody = z
  .object({
    action: z.enum(['search', 'sync', 'translate']),
    language: language.optional(),
    /** A subtitle next to the video, as the player knows it (`ext-<id>`). */
    subtitle: z.string().regex(/^ext-\d{1,9}$/).optional(),
  })
  .strict();
/** Subtitles one person may ask Bazarr for per hour. */
const ACTIONS_PER_HOUR = 10;

/**
 * Bazarr (optional): administrators set its address and API key under Admin → Integrations; viewers ask it
 * for a better subtitle from the player (search again, sync with the sound, translate).
 */
export async function bazarrRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  app.get('/api/admin/bazarr', { preHandler: requireAdmin }, async () => ctx.bazarr.safeConfig());

  app.put('/api/admin/bazarr', { preHandler: requireAdmin }, async (request) => {
    const body = configBody.parse(request.body);
    const url = normalizeArrUrl(body.url, 'Bazarr');
    if (!url) {
      ctx.settings.update({ bazarr: { url: '', apiKey: '' } });
      ctx.bazarr.forget();
      ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: 'bazarr disabled' });
      return { url: '', hasKey: false, version: null };
    }
    const previous = ctx.settings.get().bazarr;
    // The saved key only goes to the address it was saved for.
    const apiKey = body.apiKey || (sameOrigin(previous.url, url) ? previous.apiKey : '');
    if (!apiKey) throw new HttpError(400, 'Enter the API key from Bazarr settings (Settings → General → Security).');
    const { version } = await ctx.bazarr.test(url, apiKey);
    ctx.settings.update({ bazarr: { url, apiKey } });
    ctx.bazarr.forget();
    ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: `bazarr connected at ${url}` });
    return { url, hasKey: true, version };
  });

  app.post('/api/admin/bazarr/test', { preHandler: requireAdmin }, async () => {
    const { version } = await ctx.bazarr.testSaved();
    return { ...ctx.bazarr.safeConfig(), version, connected: true };
  });

  /** A media file the viewer may see; the same answer as a missing one otherwise. */
  function visibleFile(idParam: string, user: SessionUser) {
    const id = parseId(idParam);
    const file = db.select({ id: mediaFiles.id, libraryId: mediaFiles.libraryId }).from(mediaFiles).where(eq(mediaFiles.id, id)).get();
    if (!file || !canSeeFile(db, ctx.access.scope(user), file.libraryId, file.id)) throw notFound('Media file');
    return file;
  }

  /**
   * What Bazarr can do for this file's subtitles, for the player's "Improve subtitle" menu: the languages
   * to search for or translate to, the subtitles next to the video it can sync or translate, and what it
   * is doing now. `available: false` hides the menu.
   */
  /** The subtitle a finished job made, as the player lists subtitles (a fresh address, so a synced file loads again). */
  function resultOption(fileId: number, job: ImproveJob | null) {
    if (!job || job.state !== 'done' || !job.result) return null;
    const row = db.select().from(subtitles).where(eq(subtitles.id, job.result)).get();
    if (!row || row.mediaFileId !== fileId) return null;
    const key = `ext-${row.id}`;
    return {
      key,
      kind: 'external' as const,
      label: row.label,
      language: row.language,
      languageName: row.language ? languageName(row.language) : null,
      title: /\(SDH\)/i.test(row.label) ? 'SDH' : null,
      forced: row.forced,
      isDefault: false,
      url: `/api/subtitles/${row.id}.vtt?v=${job.finishedAt ?? job.startedAt}`,
      delay: 0,
      delayUrl: `/api/media/${fileId}/subtitles/${key}/delay`,
    };
  }

  app.get<{ Params: { id: string } }>('/api/media/:id/subtitles/improve', { preHandler: requireUser }, async (request) => {
    const file = visibleFile(request.params.id, request.user!);
    const job = ctx.bazarr.job(file.id);
    if (!ctx.bazarr.configured()) return { available: false, reason: 'off' as const, job: null, result: null };
    const result = resultOption(file.id, job);
    const item = await ctx.bazarr.item(file.id).catch(() => null);
    if (!item) return { available: false, reason: 'unknown' as const, job, result };
    const languages = await ctx.bazarr.languages();
    const known = new Map(item.subtitles.map((s) => [s.name, s]));
    const here = db.select().from(subtitles).where(eq(subtitles.mediaFileId, file.id)).all();
    return {
      available: true,
      languages,
      subtitles: here
        .map((s) => ({ row: s, bazarr: known.get(baseName(s.path)) }))
        .filter((s) => s.bazarr)
        .map(({ row, bazarr }) => ({ key: `ext-${row.id}`, label: row.label, language: bazarr!.language })),
      job,
      result,
    };
  });

  const recent = new Map<number, number[]>();
  app.post<{ Params: { id: string } }>('/api/media/:id/subtitles/improve', { preHandler: requireUser }, async (request, reply) => {
    const body = improveBody.parse(request.body);
    const user = request.user!;
    const file = visibleFile(request.params.id, user);
    const account = accountOf(user);
    const now = Date.now();
    const mine = (recent.get(account) ?? []).filter((t) => t > now - 3_600_000);
    if (mine.length >= ACTIONS_PER_HOUR) throw new HttpError(429, 'You asked for many subtitles in the last hour. Try again later.');
    let name: string | undefined;
    if (body.subtitle) {
      const row = db.select().from(subtitles).where(eq(subtitles.id, Number(body.subtitle.slice(4)))).get();
      if (!row || row.mediaFileId !== file.id) throw notFound('Subtitle');
      name = baseName(row.path);
    }
    const job = await ctx.bazarr.start(file.id, { action: body.action, language: body.language, subtitle: name });
    recent.set(account, [...mine, now]);
    return reply.code(202).send({ job });
  });
}
