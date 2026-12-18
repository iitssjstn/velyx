import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin } from '../app.js';
import { eq, sql } from 'drizzle-orm';
import { movies, shows } from '../db/schema.js';
import { HttpError, parseId } from '../http-error.js';
import { normalizeArrUrl, type ArrServiceName } from '../services/arr.js';

const serviceParam = z.enum(['sonarr', 'radarr']);
const configBody = z.object({ url: z.string().trim().max(300), apiKey: z.string().trim().min(8).max(200).optional(), webUrl: z.string().trim().max(300).optional() });
const linkParams = z.object({ type: z.enum(['movie', 'show']), id: z.string() }).strict();
const removeQuery = z.object({ deleteFiles: z.enum(['true', 'false']).default('false') });

export async function arrRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/admin/arr', { preHandler: requireAdmin }, async (request) => ({
    sonarr: ctx.arr.safeConfig('sonarr', request.hostname),
    radarr: ctx.arr.safeConfig('radarr', request.hostname),
  }));

  app.put<{ Params: { service: string } }>('/api/admin/arr/:service', { preHandler: requireAdmin }, async (request) => {
    const service = serviceParam.parse(request.params.service) as ArrServiceName;
    const body = configBody.parse(request.body);
    const url = normalizeArrUrl(body.url);
    if (!url) {
      save(service, '', '', '');
      ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: `${service} disabled` });
      return { url: '', hasKey: false, version: null };
    }
    const previous = ctx.settings.get()[service];
    // The saved key only goes to the address it was saved for: someone who can change the address
    // must not be able to send it elsewhere.
    const apiKey = body.apiKey || (sameOrigin(previous.url, url) ? previous.apiKey : '');
    if (!apiKey) throw new HttpError(400, `Enter the API key from ${service === 'sonarr' ? 'Sonarr' : 'Radarr'} settings.`);
    // Left out: the browser address stays as it was; empty: the browser uses the same address.
    const webUrl = body.webUrl === undefined ? (previous.webUrl ?? '') : normalizeArrUrl(body.webUrl, service === 'sonarr' ? 'Sonarr' : 'Radarr');
    const { version } = await ctx.arr.test(service, url, apiKey);
    save(service, url, apiKey, webUrl);
    ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: `${service} connected at ${url}${webUrl ? `, opened at ${webUrl}` : ''}` });
    return { url, hasKey: true, webUrl, opensAt: ctx.arr.browserUrl(service, request.hostname), version };
  });

  app.post<{ Params: { service: string } }>('/api/admin/arr/:service/test', { preHandler: requireAdmin }, async (request) => {
    const service = serviceParam.parse(request.params.service) as ArrServiceName;
    const { version } = await ctx.arr.testSaved(service);
    return { ...ctx.arr.safeConfig(service, request.hostname), version, connected: true };
  });

  /**
   * The page of a movie in Radarr or a series in Sonarr, for the ⋯ menu on its page here (administrators
   * only). `url` is null when the service is not connected, does not have the title, or does not answer.
   */
  app.get<{ Params: { type: string; id: string } }>('/api/admin/arr/link/:type/:id', { preHandler: requireAdmin }, async (request) => {
    const params = linkParams.parse(request.params);
    const id = parseId(params.id);
    const service: ArrServiceName = params.type === 'movie' ? 'radarr' : 'sonarr';
    const ids: { tmdbId: number | null; tvdbId: number | null } | undefined =
      params.type === 'movie'
        ? ctx.db.select({ tmdbId: movies.tmdbId, tvdbId: sql<null>`null` }).from(movies).where(eq(movies.id, id)).get()
        : ctx.db.select({ tmdbId: shows.tmdbId, tvdbId: shows.tvdbId }).from(shows).where(eq(shows.id, id)).get();
    if (!ids) throw new HttpError(404, params.type === 'movie' ? 'Movie not found.' : 'Show not found.');
    if (!ctx.arr.configured(service)) return { service, url: null };
    try {
      return { service, url: await ctx.arr.pageOf(service, ids, request.hostname) };
    } catch {
      return { service, url: null };
    }
  });

  app.get<{ Params: { service: string } }>('/api/admin/arr/:service/items', { preHandler: requireAdmin }, async (request) => {
    const service = serviceParam.parse(request.params.service) as ArrServiceName;
    return { items: await ctx.arr.list(service) };
  });

  app.delete<{ Params: { service: string; id: string } }>('/api/admin/arr/:service/items/:id', { preHandler: requireAdmin }, async (request) => {
    const service = serviceParam.parse(request.params.service) as ArrServiceName;
    const id = parseId(request.params.id);
    const { deleteFiles } = removeQuery.parse(request.query);
    await ctx.arr.remove(service, id, deleteFiles === 'true');
    ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: `${service} removed item ${id}${deleteFiles === 'true' ? ' and its files' : ' (files kept)'}` });
    return { ok: true };
  });

  // ---- requests without Seerr: who handles them, and where Radarr/Sonarr put what is requested

  const requestSettings = () => {
    const r = ctx.settings.get().requests;
    const side = (service: ArrServiceName) => ({ ...r[service], connected: ctx.arr.configured(service), ready: ctx.requests.ready(service) });
    return { via: r.via, autoApprove: r.autoApprove, radarr: side('radarr'), sonarr: side('sonarr'), seerr: ctx.seerr.configured(), catalog: ctx.discover.fromTmdb };
  };

  app.get('/api/admin/requests', { preHandler: requireAdmin }, async () => requestSettings());

  /** The quality profiles and root folders of Radarr or Sonarr, to choose from. */
  app.get<{ Params: { service: string } }>('/api/admin/requests/:service/options', { preHandler: requireAdmin }, async (request) => {
    const service = serviceParam.parse(request.params.service) as ArrServiceName;
    const [profiles, folders] = await Promise.all([ctx.arr.qualityProfiles(service), ctx.arr.rootFolders(service)]);
    return { profiles, folders };
  });

  const target = z.object({ qualityProfileId: z.number().int().positive().nullable(), rootFolder: z.string().trim().max(1000) }).strict();
  const requestBody = z.object({ via: z.enum(['seerr', 'vidalune']), autoApprove: z.boolean(), radarr: target.optional(), sonarr: target.optional() }).strict();

  app.put('/api/admin/requests', { preHandler: requireAdmin }, async (request) => {
    const body = requestBody.parse(request.body);
    const current = ctx.settings.get().requests;
    const next = { ...current, via: body.via, autoApprove: body.autoApprove };
    for (const service of ['radarr', 'sonarr'] as const) {
      const t = body[service];
      if (!t) continue;
      // Only what Radarr/Sonarr really have: a profile or folder that is not there would fail every request.
      if ((t.qualityProfileId || t.rootFolder) && ctx.arr.configured(service)) {
        const [profiles, folders] = await Promise.all([ctx.arr.qualityProfiles(service), ctx.arr.rootFolders(service)]);
        if (t.qualityProfileId && !profiles.some((p) => p.id === t.qualityProfileId)) throw new HttpError(400, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} has no such quality profile.`);
        if (t.rootFolder && !folders.some((f) => f.path === t.rootFolder)) throw new HttpError(400, `${service === 'sonarr' ? 'Sonarr' : 'Radarr'} has no such folder.`);
      }
      next[service] = { qualityProfileId: t.qualityProfileId, rootFolder: t.rootFolder };
    }
    // Whether Vidalune took any requests before (chosen and set up), not only chosen.
    const wasVidalune = ctx.requests.vidaluneActive();
    ctx.settings.update({ requests: next });
    if (next.via === 'vidalune' && !ctx.requests.ready('radarr') && !ctx.requests.ready('sonarr')) {
      ctx.settings.update({ requests: { ...next, via: current.via } });
      throw new HttpError(400, 'Choose a quality profile and folder for Radarr or Sonarr first.');
    }
    // Vidalune starts taking requests: the ones made through Seerr are followed by Vidalune from now on.
    const imported = next.via === 'vidalune' && !wasVidalune ? await ctx.requests.importFromSeerr() : 0;
    ctx.discover.forget();
    ctx.audit.record('settings.updated', {
      actor: request.user,
      ip: request.ip,
      detail: `requests via ${next.via === 'vidalune' ? 'Vidalune (Sonarr/Radarr)' : 'Seerr'}${next.autoApprove ? ', approved automatically' : ''}${imported ? `, ${imported} taken over from Seerr` : ''}`,
    });
    return { ...requestSettings(), imported };
  });

  function save(service: ArrServiceName, url: string, apiKey: string, webUrl: string): void {
    if (service === 'sonarr') ctx.settings.update({ sonarr: { url, apiKey, webUrl } });
    else ctx.settings.update({ radarr: { url, apiKey, webUrl } });
    ctx.arr.forget();
  }
}

/** Same scheme, host and port: the saved key may go along. */
export function sameOrigin(a: string, b: string): boolean {
  try {
    return Boolean(a) && new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
