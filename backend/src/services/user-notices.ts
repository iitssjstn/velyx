import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { movies, shows, userNotices } from '../db/schema.js';

/** Notices older than this are removed; a viewer's list stays short. */
const KEEP_MS = 90 * 86_400_000;

export type NoticeKind = 'requestAvailable' | 'requestDeclined';

export interface NoticeInput {
  userId: number;
  kind: NoticeKind;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  reason?: string | null;
  /** Of a show that is here now: which seasons came. */
  seasons?: number[] | null;
}

export interface NoticeView {
  id: number;
  kind: NoticeKind;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  reason: string | null;
  /** Of a show that is here now: which seasons came, in order (null: a movie, or not known). */
  seasons: number[] | null;
  /** Its page on this server, once it is here (null: not, or not any more). */
  local: { type: 'movie' | 'show'; id: number } | null;
  createdAt: number;
  read: boolean;
}

function cleanSeasons(v: number[] | null | undefined): string | null {
  const out = [...new Set((v ?? []).filter((n) => Number.isInteger(n) && n > 0 && n <= 1000))].sort((a, b) => a - b);
  return out.length ? JSON.stringify(out) : null;
}

function seasonList(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) && v.length && v.every((n) => Number.isInteger(n) && n > 0) ? (v as number[]) : null;
  } catch {
    return null;
  }
}

/**
 * Messages for one viewer, about the titles they asked for: it is on the server now, or an
 * administrator declined it (with why, when given). Shown with a bell on the website and in the app.
 */
export class UserNotices {
  constructor(private readonly db: DB) {}

  add(n: NoticeInput): void {
    this.db
      .insert(userNotices)
      .values({ userId: n.userId, kind: n.kind, mediaType: n.mediaType, tmdbId: n.tmdbId, title: n.title.slice(0, 300), posterPath: n.posterPath, reason: n.reason ? n.reason.slice(0, 300) : null, seasons: cleanSeasons(n.seasons) })
      .run();
    this.db.delete(userNotices).where(lt(userNotices.createdAt, Date.now() - KEEP_MS)).run();
  }

  list(userId: number, limit = 30): { items: NoticeView[]; unread: number } {
    const rows = this.db.select().from(userNotices).where(eq(userNotices.userId, userId)).orderBy(desc(userNotices.createdAt), desc(userNotices.id)).limit(limit).all();
    const local = this.localOf(rows);
    const items = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      mediaType: r.mediaType,
      tmdbId: r.tmdbId,
      title: r.title,
      posterPath: r.posterPath,
      reason: r.reason,
      seasons: seasonList(r.seasons),
      local: local.get(`${r.mediaType}:${r.tmdbId}`) ?? null,
      createdAt: r.createdAt,
      read: r.readAt !== null,
    }));
    return { items, unread: this.unread(userId) };
  }

  unread(userId: number): number {
    return this.db.select({ n: sql<number>`count(*)` }).from(userNotices).where(and(eq(userNotices.userId, userId), isNull(userNotices.readAt))).get()!.n;
  }

  markAllRead(userId: number): void {
    this.db.update(userNotices).set({ readAt: Date.now() }).where(and(eq(userNotices.userId, userId), isNull(userNotices.readAt))).run();
  }

  /** Where each title is on this server now (its page checks who may see it). */
  private localOf(rows: Array<{ mediaType: 'movie' | 'tv'; tmdbId: number }>): Map<string, { type: 'movie' | 'show'; id: number }> {
    const out = new Map<string, { type: 'movie' | 'show'; id: number }>();
    const movieIds = [...new Set(rows.filter((r) => r.mediaType === 'movie').map((r) => r.tmdbId))];
    const showIds = [...new Set(rows.filter((r) => r.mediaType === 'tv').map((r) => r.tmdbId))];
    if (movieIds.length)
      for (const m of this.db.select({ id: movies.id, tmdbId: movies.tmdbId }).from(movies).where(inArray(movies.tmdbId, movieIds)).orderBy(movies.id).all())
        if (m.tmdbId !== null && !out.has(`movie:${m.tmdbId}`)) out.set(`movie:${m.tmdbId}`, { type: 'movie', id: m.id });
    if (showIds.length)
      for (const s of this.db.select({ id: shows.id, tmdbId: shows.tmdbId }).from(shows).where(inArray(shows.tmdbId, showIds)).orderBy(shows.id).all())
        if (s.tmdbId !== null && !out.has(`tv:${s.tmdbId}`)) out.set(`tv:${s.tmdbId}`, { type: 'show', id: s.id });
    return out;
  }
}
