import { and, asc, eq } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { episodes, upcomingEpisodes } from '../db/schema.js';
import { localized } from './localize.js';

export interface UpcomingEpisode {
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
}

/**
 * Episodes of a show that TMDB has and the server does not (announced, or aired but not fetched), in
 * order; one season when `season` is given. An episode that has arrived since is left out.
 */
export function upcomingOf(db: DB, showId: number, language: string | null | undefined, season?: number): UpcomingEpisode[] {
  const where = season === undefined ? eq(upcomingEpisodes.showId, showId) : and(eq(upcomingEpisodes.showId, showId), eq(upcomingEpisodes.seasonNumber, season));
  const rows = db.select().from(upcomingEpisodes).where(where).orderBy(asc(upcomingEpisodes.seasonNumber), asc(upcomingEpisodes.episodeNumber)).all();
  if (!rows.length) return [];
  const here = new Set(
    db
      .select({ s: episodes.seasonNumber, e: episodes.episodeNumber })
      .from(episodes)
      .where(eq(episodes.showId, showId))
      .all()
      .map((e) => `${e.s}x${e.e}`),
  );
  return rows
    .filter((r) => !here.has(`${r.seasonNumber}x${r.episodeNumber}`))
    .map((r) => {
      const l = localized(r, language);
      return { seasonNumber: r.seasonNumber, episodeNumber: r.episodeNumber, title: l.title, overview: l.overview, airDate: r.airDate, runtime: r.runtime, stillPath: r.stillPath };
    });
}

/** Today as YYYY-MM-DD in the server's time zone (TMDB's air dates are plain dates). */
export function today(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The first episode that has not aired yet (today counts as not yet), or null. */
export function nextToAir(list: UpcomingEpisode[], day: string): UpcomingEpisode | null {
  return list.filter((e) => e.airDate && e.airDate >= day).sort((a, b) => a.airDate!.localeCompare(b.airDate!) || a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)[0] ?? null;
}
