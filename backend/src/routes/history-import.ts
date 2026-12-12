import type { FastifyInstance } from 'fastify';
import { asc } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin } from '../app.js';
import { users } from '../db/schema.js';
import { HttpError } from '../http-error.js';
import { normalizeArrUrl } from '../services/arr.js';
import type { ImportCounts } from '../services/history-import.js';

const connection = {
  source: z.enum(['plex', 'jellyfin']),
  url: z.string().trim().min(1).max(300),
  token: z.string().trim().min(8).max(300),
};
const usersBody = z.object(connection).strict();
const importBody = z
  .object({
    ...connection,
    pairs: z
      .array(z.object({ from: z.string().trim().min(1).max(100), to: z.number().int().positive() }).strict())
      .min(1)
      .max(50),
    apply: z.boolean(),
  })
  .strict();

/**
 * Admin → Integrations → "Bring your watch history": reads what people watched on Plex or Jellyfin and
 * writes it to their Vidalune account or profile. The token is only used for these requests: it is never
 * saved, logged or sent back.
 */
export async function historyImportRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  const sourceName = { plex: 'Plex', jellyfin: 'Jellyfin' } as const;

  /** Vidalune accounts and their profiles, to choose who gets each person's history. */
  function targets() {
    const rows = db.select({ id: users.id, username: users.username, displayName: users.displayName, ownerId: users.ownerId }).from(users).orderBy(asc(users.id)).all();
    const name = (r: (typeof rows)[number]) => r.displayName || r.username;
    const byId = new Map(rows.map((r) => [r.id, r]));
    return rows.map((r) => ({ id: r.id, name: name(r), profileOf: r.ownerId ? name(byId.get(r.ownerId) ?? r) : null }));
  }

  app.post('/api/admin/history-import/users', { preHandler: requireAdmin }, async (request) => {
    const body = usersBody.parse(request.body);
    const url = normalizeArrUrl(body.url, sourceName[body.source]);
    return { users: await ctx.historyImport.users(body.source, url, body.token), targets: targets() };
  });

  app.post('/api/admin/history-import', { preHandler: requireAdmin }, async (request) => {
    const body = importBody.parse(request.body);
    const url = normalizeArrUrl(body.url, sourceName[body.source]);
    const known = new Set(targets().map((t) => t.id));
    const people = new Map((await ctx.historyImport.users(body.source, url, body.token)).map((u) => [u.id, u]));
    for (const pair of body.pairs) {
      if (!people.has(pair.from)) throw new HttpError(400, '{name} has no such user.', { name: sourceName[body.source] });
      if (!known.has(pair.to)) throw new HttpError(400, 'Choose an existing Vidalune account or profile.');
    }
    const results: Array<{ from: string; to: number } & ImportCounts> = [];
    for (const pair of body.pairs) {
      const items = await ctx.historyImport.items(body.source, url, body.token, pair.from);
      results.push({ from: pair.from, to: pair.to, ...ctx.historyImport.apply(pair.to, items, !body.apply) });
    }
    if (body.apply) {
      const total = results.reduce((n, r) => ({ movies: n.movies + r.movies, episodes: n.episodes + r.episodes, inProgress: n.inProgress + r.inProgress }), { movies: 0, episodes: 0, inProgress: 0 });
      ctx.audit.record('history.imported', {
        actor: request.user,
        ip: request.ip,
        detail: `${sourceName[body.source]}: ${results.length} user(s), ${total.movies} movies and ${total.episodes} episodes watched, ${total.inProgress} resume points`,
      });
    }
    return { results };
  });
}
