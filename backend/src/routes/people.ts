import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireUser } from '../app.js';
import { notFound } from '../http-error.js';

const params = z.object({ tmdbId: z.coerce.number().int().positive().max(9_999_999_999) }).strict();

/** A person from a cast or crew: details from TMDB, and what they were in (on this server first). */
export async function peopleRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get<{ Params: { tmdbId: string } }>('/api/people/:tmdbId', { preHandler: requireUser }, async (request) => {
    const parsed = params.safeParse(request.params);
    if (!parsed.success) throw notFound('Person');
    const person = await ctx.people.get(parsed.data.tmdbId, ctx.access.scope(request.user!));
    if (!person) throw notFound('Person');
    // A kids profile sees only what is on the server for its age, not everything else they played in.
    return request.user!.maxAge != null ? { ...person, other: [] } : person;
  });
}
