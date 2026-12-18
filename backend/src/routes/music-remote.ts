import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireUser } from '../app.js';
import { HttpError } from '../http-error.js';
import { MusicRemote, WAIT_MS } from '../services/music-remote.js';

const deviceId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const repeat = z.enum(['off', 'all', 'one']);
const track = z
  .object({
    id: z.number().int().positive(),
    title: z.string().max(500),
    artist: z.string().max(500),
    album: z.string().max(500),
    albumId: z.number().int().positive(),
    cover: z.string().max(500).nullable(),
    durationSec: z.number().min(0).max(86_400).nullable(),
  })
  // The rest of a track as the music API gives it (number, year, favorite, …): passed along as is.
  .catchall(z.union([z.string().max(500), z.number(), z.boolean(), z.null()]));
const state = z
  .object({
    track: track.nullable(),
    playing: z.boolean(),
    position: z.number().min(0).max(86_400),
    duration: z.number().min(0).max(86_400),
    shuffle: z.boolean(),
    repeat,
    upNext: z.array(track).max(5),
    volume: z.number().min(0).max(1).nullable(),
  })
  .strict();
const reportBody = z
  .object({
    id: deviceId,
    name: z.string().trim().min(1).max(60),
    kind: z.enum(['web', 'phone', 'tablet', 'tv']),
    state: state.nullable(),
  })
  .strict();
const waitQuery = z
  .object({
    device: deviceId,
    since: z.coerce.number().int().min(0).default(0),
    /** Seconds to wait at most (the app gives up on a question after 15). */
    wait: z.coerce.number().int().min(1).max(WAIT_MS / 1000).optional(),
  })
  .strict();
const command = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['toggle', 'play', 'pause', 'next', 'previous', 'shuffle', 'repeat', 'stop']) }).strict(),
  z.object({ type: z.literal('seek'), position: z.number().min(0).max(86_400) }).strict(),
  z.object({ type: z.literal('volume'), volume: z.number().min(0).max(1) }).strict(),
  z.object({ type: z.literal('give'), to: deviceId }).strict(),
  z.object({ type: z.literal('enqueue'), tracks: z.array(track).min(1).max(500), next: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('take'),
      tracks: z.array(track).min(1).max(500),
      index: z.number().int().min(0).max(499),
      position: z.number().min(0).max(86_400),
      playing: z.boolean(),
      shuffle: z.boolean(),
      repeat,
    })
    .strict(),
]);
const commandBody = z.object({ from: deviceId, target: deviceId, command }).strict();
const leaveBody = z.object({ id: deviceId }).strict();

/**
 * Controlling music on another device: each player reports what it plays and waits for commands;
 * the others of the same profile see it and can control it. Only with a sign-in (not with a token
 * for one track), and not for a kids profile (which has no music).
 */
export async function musicRemoteRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const remote = new MusicRemote();
  app.addHook('onClose', async () => remote.close());

  function profile(request: FastifyRequest): number {
    if (request.castFile !== null || request.castTrack !== null || !request.sessionToken) throw new HttpError(403, 'Sign in first.');
    if (ctx.access.scope(request.user!).maxAge != null) throw new HttpError(403, 'This profile has no music.');
    return request.user!.id;
  }
  const bad = (reply: FastifyReply, error: z.ZodError) => reply.code(400).send({ error: error.issues[0]?.message ?? 'Invalid request.' });

  /** This device: who it is and what it plays. */
  app.post('/api/music/remote/device', { preHandler: requireUser }, async (request, reply) => {
    const userId = profile(request);
    const body = reportBody.safeParse(request.body);
    if (!body.success) return bad(reply, body.error);
    if (!remote.report(userId, body.data)) throw new HttpError(429, 'Too many devices.');
    return { ok: true };
  });

  /** This device leaves (the page or the app closes). */
  app.post('/api/music/remote/leave', { preHandler: requireUser }, async (request, reply) => {
    const userId = profile(request);
    const body = leaveBody.safeParse(request.body);
    if (!body.success) return bad(reply, body.error);
    remote.leave(userId, body.data.id);
    return { ok: true };
  });

  /**
   * The devices of this profile and what they play, and the commands for this device. With `since`
   * (the version it saw last) it waits until something changes, at most 20 seconds
   * (or `wait`).
   */
  app.get('/api/music/remote', { preHandler: requireUser }, async (request, reply) => {
    const userId = profile(request);
    const q = waitQuery.safeParse(request.query);
    if (!q.success) return bad(reply, q.error);
    const closed = new Promise<void>((resolve) => reply.raw.once('close', () => resolve()));
    return q.data.since ? remote.wait(userId, q.data.device, q.data.since, (q.data.wait ?? WAIT_MS / 1000) * 1000, closed) : remote.view(userId, q.data.device);
  });

  /** Asks another device of this profile to do something; 404 when it is not there (any more). */
  app.post('/api/music/remote/command', { preHandler: requireUser }, async (request, reply) => {
    const userId = profile(request);
    const body = commandBody.safeParse(request.body);
    if (!body.success) return bad(reply, body.error);
    if (!remote.send(userId, body.data.from, body.data.target, body.data.command)) throw new HttpError(404, 'That device is not there any more.');
    return { ok: true };
  });
}
