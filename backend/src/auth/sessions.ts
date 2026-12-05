import crypto from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../i18n/index.js';

export const SESSION_COOKIE = 'velyx_session';

/** Cookie settings for a session: it lives as long as the session does on the server. */
export function sessionCookieOptions(cookieSecure: 'auto' | boolean, protocol: string, ttlMs: number) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: cookieSecure === 'auto' ? protocol === 'https' : cookieSecure,
    signed: true,
    maxAge: Math.floor(ttlMs / 1000),
  };
}

export interface SessionUser {
  /** Who is watching: the profile's own row (its progress, lists and preferences); the account itself for its main profile. */
  id: number;
  /** The signed-in account (role, libraries, Seerr, password, sign-ins); missing = the same as `id`. */
  accountId?: number;
  /** The account's user name. */
  username: string;
  /** The profile's name (the account's display name for its main profile). */
  displayName: string | null;
  /** The account's role. */
  role: 'admin' | 'user';
  avatarFile: string | null;
  language: Language;
  /** A children's profile: only titles rated for this age or younger. */
  maxAge?: number | null;
}

/** The signed-in account behind a viewer (a profile's owner). */
export function accountOf(user: Pick<SessionUser, 'id' | 'accountId'>): number {
  return user.accountId ?? user.id;
}

type UserRow = typeof users.$inferSelect;

/** The request's user for an account watching as one of its profiles (or as itself). */
export function viewerUser(account: Pick<UserRow, 'id' | 'username' | 'displayName' | 'role' | 'avatarFile' | 'language'>, profile?: Pick<UserRow, 'id' | 'displayName' | 'avatarFile' | 'language' | 'maxAge'> | null): SessionUser {
  const viewer = profile ?? account;
  return {
    id: viewer.id,
    accountId: account.id,
    username: account.username,
    displayName: viewer.displayName,
    // A kids profile is never an administrator, also on an administrator's account.
    role: profile?.maxAge != null ? 'user' : account.role,
    avatarFile: viewer.avatarFile,
    language: isLanguage(viewer.language) ? viewer.language : DEFAULT_LANGUAGE,
    maxAge: profile?.maxAge ?? null,
  };
}

/**
 * Resolves who a viewer id is: the account and, when it is one of its profiles, that profile. Null when
 * either is gone or the account is disabled.
 */
export function resolveViewer(db: DB, viewerId: number): SessionUser | null {
  const row = db.select().from(users).where(eq(users.id, viewerId)).get();
  if (!row) return null;
  const account = row.ownerId === null ? row : db.select().from(users).where(eq(users.id, row.ownerId)).get();
  if (!account || account.disabled || account.ownerId !== null) return null;
  return viewerUser(account, row.ownerId === null ? null : row);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * The id shown in the UI and used to revoke a session. Derived from the stored hash (which is
 * derived from the token), so neither the token nor the stored key is ever sent to a browser.
 */
export function publicSessionId(storedId: string): string {
  return crypto.createHash('sha256').update(`velyx-session:${storedId}`).digest('hex').slice(0, 20);
}

/** "Firefox on Windows" style label from a User-Agent header. */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(ua)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl|wget|python|okhttp/i.test(ua)
              ? 'Script'
              : 'Browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  return os ? `${browser} on ${os}` : browser;
}

export type SessionClient = 'web' | 'app';

export interface SessionInfo {
  id: string;
  /** 'app': signed in from the Vidalune app (with deviceName), 'web': a browser. */
  client: SessionClient;
  deviceName: string | null;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  userAgent: string | null;
  device: string;
  ip: string | null;
  current: boolean;
}

export class SessionService {
  constructor(
    private readonly db: DB,
    private readonly ttlDays: number,
  ) {}

  get ttlMs(): number {
    return this.ttlDays * 24 * 60 * 60 * 1000;
  }

  create(userId: number, userAgent?: string, ip?: string, app?: { deviceName: string }): { token: string; expiresAt: number } {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + this.ttlMs;
    this.db
      .insert(sessions)
      .values({
        id: hashToken(token),
        userId,
        expiresAt,
        userAgent: userAgent?.slice(0, 255) ?? null,
        ip: ip?.slice(0, 64) ?? null,
        client: app ? 'app' : 'web',
        deviceName: app ? app.deviceName.slice(0, 64) : null,
      })
      .run();
    return { token, expiresAt };
  }

  /** Active sessions of a user, newest activity first. */
  list(userId: number, currentToken?: string): SessionInfo[] {
    const current = currentToken ? hashToken(currentToken) : null;
    return this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, Date.now())))
      .all()
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((s) => ({
        id: publicSessionId(s.id),
        client: s.client,
        deviceName: s.deviceName,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        userAgent: s.userAgent,
        device: s.client === 'app' ? (s.deviceName ?? 'Vidalune app') : describeUserAgent(s.userAgent),
        ip: s.ip,
        current: s.id === current,
      }));
  }

  /** Whether this sign-in of the user (by its public id) is still there: signed out, it is gone. */
  alive(userId: number, publicId: string, now = Date.now()): boolean {
    return this.db
      .select({ id: sessions.id, expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(eq(sessions.userId, userId))
      .all()
      .some((r) => r.expiresAt > now && publicSessionId(r.id) === publicId);
  }

  /** The public id of the sign-in a token belongs to. */
  publicIdOf(token: string): string {
    return publicSessionId(hashToken(token));
  }

  /** Ends one session of a user by its public id. Returns false when there is no such session. */
  revoke(userId: number, publicId: string): boolean {
    const rows = this.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId)).all();
    const row = rows.find((r) => publicSessionId(r.id) === publicId);
    if (!row) return false;
    this.db.delete(sessions).where(eq(sessions.id, row.id)).run();
    return true;
  }

  /** Resolves a token to an active, enabled user. Extends the session (sliding expiry) at most once per hour. */
  resolve(token: string | undefined, ip?: string): SessionUser | null {
    return this.resolveSession(token, ip)?.user ?? null;
  }

  /** Like resolve(), and says whether the session was just extended (so its cookie can be renewed too). */
  resolveSession(token: string | undefined, ip?: string): { user: SessionUser; extended: boolean; client: SessionClient; deviceName: string | null } | null {
    if (!token || token.length > 128) return null;
    const id = hashToken(token);
    const now = Date.now();
    const row = this.db
      .select({
        sessionId: sessions.id,
        lastSeenAt: sessions.lastSeenAt,
        client: sessions.client,
        deviceName: sessions.deviceName,
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        role: users.role,
        avatarFile: users.avatarFile,
        language: users.language,
        disabled: users.disabled,
        ownerId: users.ownerId,
        profileId: sessions.profileId,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.id, id), gt(sessions.expiresAt, now)))
      .get();
    // A profile never signs in: a sign-in always belongs to an account.
    if (!row || row.disabled || row.ownerId !== null) return null;
    const extended = now - row.lastSeenAt > 60 * 60 * 1000;
    if (extended) {
      this.db
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt: now + this.ttlMs, ...(ip ? { ip: ip.slice(0, 64) } : {}) })
        .where(eq(sessions.id, id))
        .run();
    }
    const profile = row.profileId === null ? null : (this.db.select().from(users).where(and(eq(users.id, row.profileId), eq(users.ownerId, row.id))).get() ?? null);
    const user = viewerUser(row, profile);
    return { user, extended, client: row.client, deviceName: row.deviceName };
  }

  /** Makes a sign-in watch as one of its account's profiles (null: the main profile). */
  setProfile(token: string, profileId: number | null): void {
    this.db.update(sessions).set({ profileId }).where(eq(sessions.id, hashToken(token))).run();
  }

  /** The profile a sign-in watches as (null: the main profile), by its token. */
  profileOf(token: string): number | null {
    return this.db.select({ p: sessions.profileId }).from(sessions).where(eq(sessions.id, hashToken(token))).get()?.p ?? null;
  }

  destroy(token: string | undefined): void {
    if (!token) return;
    this.db.delete(sessions).where(eq(sessions.id, hashToken(token))).run();
  }

  /** Ends all sessions of a user except `exceptToken`'s. Returns how many were ended. */
  destroyAllForUser(userId: number, exceptToken?: string): number {
    const rows = this.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId)).all();
    const keep = exceptToken ? hashToken(exceptToken) : null;
    let n = 0;
    for (const r of rows) {
      if (r.id !== keep) {
        this.db.delete(sessions).where(eq(sessions.id, r.id)).run();
        n++;
      }
    }
    return n;
  }

  purgeExpired(): number {
    return this.db.delete(sessions).where(lt(sessions.expiresAt, Date.now())).run().changes;
  }
}
