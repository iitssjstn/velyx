import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin } from '../app.js';
import { SETUP_STEPS } from '../services/settings.js';

const body = z.object({ open: z.boolean(), step: z.enum(SETUP_STEPS), history: z.literal(true) }).partial().strict();

/** Admin → Quick Setup: where the administrator left off, and how this server sees its media folders. */
export async function setupGuideRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const view = () => ({ ...ctx.settings.get().setupGuide, install: ctx.updates.info().install, mediaRoots: ctx.config.mediaRoots });

  app.get('/api/admin/setup-guide', { preHandler: requireAdmin }, async () => view());

  app.put('/api/admin/setup-guide', { preHandler: requireAdmin }, async (request) => {
    ctx.settings.update({ setupGuide: { ...ctx.settings.get().setupGuide, ...body.parse(request.body) } });
    return view();
  });
}
