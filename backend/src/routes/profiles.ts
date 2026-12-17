import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin, requireUser } from '../app.js';
import { users } from '../db/schema.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { accountOf, resolveViewer } from '../auth/sessions.js';
import { ProgressiveLimiter } from '../auth/rate-limit.js';
import { HttpError, notFound, parseId } from '../http-error.js';
import { publicUser } from './auth.js';

/** An account has at most this many profiles, its own main profile included. */
export const MAX_PROFILES = 5;

/** The colours a profile can have (its round picture shows its first letter on this colour). */
export const PROFILE_COLORS = ['violet', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'pink'] as const;

/** The age limits a kids profile can have (titles rated for this age or younger). */
export const PROFILE_AGES = [6, 9, 12, 14, 16] as const;

const pinSchema = z.string().regex(/^\d{4}$/, 'A PIN is 4 digits.');
const nameSchema = z.string().trim().min(1).max(30);
const ageSchema = z.union([z.literal(6), z.literal(9), z.literal(12), z.literal(14), z.literal(16)]);

const createBody = z.strictObject({
  name: nameSchema,
  color: z.enum(PROFILE_COLORS).optional(),
  maxAge: ageSchema.nullable().optional(),
  pin: pinSchema.nullable().optional(),
});
const updateBody = z.strictObject({
  name: nameSchema.optional(),
  color: z.enum(PROFILE_COLORS).optional(),
  maxAge: ageSchema.nullable().optional(),
  /** A new PIN, or null to remove it. */
  pin: pinSchema.nullable().optional(),
});
const selectBody = z.strictObject({ id: z.number().int().positive(), pin: pinSchema.optional() });

type UserRow = typeof import('../db/schema.js').users.$inferSelect;

/** What the apps see of a profile (never its PIN). */
export function profileView(row: UserRow, accountId: number) {
  const main = row.id === accountId;
  return {
    id: row.id,
    name: row.displayName || (main ? row.username : ''),
    color: row.color ?? 'violet',
    maxAge: main ? null : row.maxAge,
    hasPin: row.pinHash !== null,
    main,
    avatarUrl: row.avatarFile ? `/api/avatars/${row.id}?v=${encodeURIComponent(row.avatarFile)}` : null,
  };
}

/** The age limit of a profile; the main profile never has one. */
function limitOf(row: UserRow, accountId: number): number | null {
  return row.id === accountId ? null : row.maxAge;
}

/** Whether moving from one profile to another shows more: from a kids profile to none or a higher age. */
export function opensUp(from: UserRow, to: UserRow, accountId: number): boolean {
  const a = limitOf(from, accountId);
  if (a === null) return false;
  const b = limitOf(to, accountId);
  return b === null || b > a;
}

/** Ids of the profiles without a PIN that a kids profile of this account could open up to. */
export function unlockedFromKids(rows: UserRow[], accountId: number): number[] {
  const kids = rows.filter((r) => limitOf(r, accountId) !== null);
  return rows.filter((r) => !r.pinHash && kids.some((k) => k.id !== r.id && opensUp(k, r, accountId))).map((r) => r.id);
}

/**
 * Profiles: several people watching on one account, each with their own progress, lists and
 * preferences. The account owner adds and changes them (from the main profile); switching to a
 * profile with a PIN asks for it. A kids profile only sees titles rated for its age.
 */
export async function profileRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const db = ctx.db;
  // Wrong PINs: 5 free tries per account, then a growing wait (also across devices).
  const pinTries = new ProgressiveLimiter({ freeAttempts: 5, baseDelayMs: 30_000, maxDelayMs: 15 * 60_000 });

  const profilesOf = (accountId: number) => {
    const account = db.select().from(users).where(and(eq(users.id, accountId), isNull(users.ownerId))).get();
    if (!account) return [];
    return [account, ...db.select().from(users).where(eq(users.ownerId, accountId)).orderBy(asc(users.id)).all()];
  };
  const profileOr404 = (accountId: number, id: number) => {
    const row = profilesOf(accountId).find((p) => p.id === id);
    if (!row) throw notFound('Profile');
    return row;
  };
  /** Adding and changing profiles happens on the main profile (which can have a PIN of its own). */
  const mayManage = (request: FastifyRequest) => {
    if (request.user!.id !== accountOf(request.user!)) throw new HttpError(403, 'Switch to the main profile to manage profiles.');
  };
  const list = (request: FastifyRequest) => {
    const account = accountOf(request.user!);
    return {
      current: request.user!.id,
      canManage: request.user!.id === account,
      max: MAX_PROFILES,
      colors: PROFILE_COLORS,
      ages: PROFILE_AGES,
      profiles: profilesOf(account).map((p) => profileView(p, account)),
      // Profiles a kids profile cannot switch to until they have a PIN (shown as a warning).
      needPin: unlockedFromKids(profilesOf(account), account),
    };
  };

  app.get('/api/profiles', { preHandler: requireUser }, async (request) => list(request));

  app.post('/api/profiles/select', { preHandler: requireUser }, async (request) => {
    const body = selectBody.parse(request.body);
    // Only a sign-in (cookie or app token) has a profile; a cast token cannot switch.
    if (!request.sessionToken) throw new HttpError(400, 'Sign in to continue.');
    const account = accountOf(request.user!);
    const target = profileOr404(account, body.id);
    // A kids profile is only a lock when the way out is locked too: it can only move to a profile
    // with fewer limits when that profile has a PIN.
    const current = profileOr404(account, request.user!.id);
    if (target.id !== current.id && !target.pinHash && opensUp(current, target, account)) {
      throw new HttpError(403, 'A kids profile can only switch to a profile with a PIN. Set a PIN on {name} from the main profile.', { name: profileView(target, account).name });
    }
    if (target.id !== request.user!.id && target.pinHash) {
      const key = [`pin:${account}`];
      const wait = pinTries.retryAfter(key);
      if (wait > 0) throw new HttpError(429, 'Too many wrong PINs. Try again in a few minutes.');
      if (!body.pin) throw new HttpError(403, 'Enter the PIN of this profile.');
      if (!(await verifyPassword(target.pinHash, body.pin))) {
        pinTries.fail(key);
        throw new HttpError(403, 'That PIN is not right.');
      }
      pinTries.reset(key);
    }
    ctx.sessions.setProfile(request.sessionToken, target.id === account ? null : target.id);
    const viewer = resolveViewer(db, target.id)!;
    return { user: publicUser(viewer), profile: profileView(target, account) };
  });

  app.post('/api/profiles', { preHandler: requireUser }, async (request) => {
    mayManage(request);
    const body = createBody.parse(request.body);
    const account = accountOf(request.user!);
    const owner = db.select().from(users).where(eq(users.id, account)).get()!;
    if (profilesOf(account).length >= MAX_PROFILES) throw new HttpError(409, 'An account has at most 5 profiles.');
    const row = db
      .insert(users)
      .values({
        // A profile never signs in: its name cannot be typed (`#` is not allowed in user names) and it has no password.
        username: `#profile:${crypto.randomBytes(8).toString('hex')}`,
        passwordHash: '!',
        displayName: body.name,
        role: 'user',
        ownerId: account,
        color: body.color ?? null,
        maxAge: body.maxAge ?? null,
        pinHash: body.pin ? await hashPassword(body.pin) : null,
        language: owner.language,
        seerrAccess: false,
      })
      .returning()
      .get();
    ctx.audit.record('user.profile_created', { actor: request.user, ip: request.ip, target: owner.username, detail: body.maxAge ? `kids ${body.maxAge}` : null });
    return profileView(row, account);
  });

  app.patch<{ Params: { id: string } }>('/api/profiles/:id', { preHandler: requireUser }, async (request) => {
    mayManage(request);
    const body = updateBody.parse(request.body);
    const account = accountOf(request.user!);
    const target = profileOr404(account, parseId(request.params.id));
    if (target.id === account && body.maxAge != null) throw new HttpError(400, 'The main profile cannot be a kids profile.');
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: Date.now() };
    if (body.name !== undefined) patch.displayName = body.name;
    if (body.color !== undefined) patch.color = body.color;
    if (body.maxAge !== undefined && target.id !== account) patch.maxAge = body.maxAge;
    if (body.pin !== undefined) patch.pinHash = body.pin === null ? null : await hashPassword(body.pin);
    const row = db.update(users).set(patch).where(eq(users.id, target.id)).returning().get();
    const changes = [
      body.name !== undefined ? 'name' : null,
      body.color !== undefined ? 'colour' : null,
      body.maxAge !== undefined ? (body.maxAge === null ? 'no age limit' : `kids ${body.maxAge}`) : null,
      body.pin !== undefined ? (body.pin === null ? 'PIN removed' : 'PIN set') : null,
    ].filter(Boolean);
    ctx.audit.record('user.profile_updated', { actor: request.user, ip: request.ip, target: request.user!.username, detail: changes.join('; ') || null });
    return profileView(row, account);
  });

  app.delete<{ Params: { id: string } }>('/api/profiles/:id', { preHandler: requireUser }, async (request) => {
    mayManage(request);
    const account = accountOf(request.user!);
    const target = profileOr404(account, parseId(request.params.id));
    if (target.id === account) throw new HttpError(400, 'The main profile cannot be removed.');
    removeProfile(target.id);
    ctx.audit.record('user.profile_deleted', { actor: request.user, ip: request.ip, target: request.user!.username });
    return { ok: true };
  });

  /** Its progress, lists and preferences go with it; devices watching as it are signed out. */
  const removeProfile = (id: number) => {
    db.delete(users).where(eq(users.id, id)).run();
    for (const ext of ['png', 'jpg', 'webp']) fs.rmSync(path.join(ctx.config.avatarDir, `${id}.${ext}`), { force: true });
  };

  // ---- administrators: the profiles of any user (to help when a PIN is forgotten)
  const accountOr404 = (idParam: string) => {
    const u = db.select().from(users).where(and(eq(users.id, parseId(idParam)), isNull(users.ownerId))).get();
    if (!u) throw notFound('User');
    return u;
  };

  app.get<{ Params: { id: string } }>('/api/users/:id/profiles', { preHandler: requireAdmin }, async (request) => {
    const u = accountOr404(request.params.id);
    return profilesOf(u.id).map((p) => profileView(p, u.id));
  });

  app.delete<{ Params: { id: string; pid: string } }>('/api/users/:id/profiles/:pid/pin', { preHandler: requireAdmin }, async (request) => {
    const u = accountOr404(request.params.id);
    const target = profileOr404(u.id, parseId(request.params.pid));
    db.update(users).set({ pinHash: null, updatedAt: Date.now() }).where(eq(users.id, target.id)).run();
    pinTries.reset([`pin:${u.id}`]);
    ctx.audit.record('user.profile_updated', { actor: request.user, ip: request.ip, target: u.username, detail: 'PIN removed' });
    return { ok: true };
  });

  app.delete<{ Params: { id: string; pid: string } }>('/api/users/:id/profiles/:pid', { preHandler: requireAdmin }, async (request) => {
    const u = accountOr404(request.params.id);
    const target = profileOr404(u.id, parseId(request.params.pid));
    if (target.id === u.id) throw new HttpError(400, 'The main profile cannot be removed.');
    removeProfile(target.id);
    ctx.audit.record('user.profile_deleted', { actor: request.user, ip: request.ip, target: u.username });
    return { ok: true };
  });
}
