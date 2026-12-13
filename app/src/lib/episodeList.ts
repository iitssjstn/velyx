import { airDay, airLabel, airText, missingLabel, seasonBadge, type EpisodeFetch } from './airing';
import { episodeCode } from './format';
import type { Language } from './i18n';
import type { SeasonSummary, ShowDetail, UpcomingEpisode } from './types';

/** The colour of a small label: the date, soon (purple), aired (amber), partly here (green), fetching, muted. */
export type PillTone = 'date' | 'soon' | 'aired' | 'partial' | 'fetching' | 'muted';

export interface Pill {
  text: string;
  tone: PillTone;
}

/**
 * The line under a show's facts about its next episode (same as the website): "Next episode: S02E07 ·
 * Title" and "Wed 17 Dec · in 4 days". Null without one.
 */
export function nextEpisodeLine(next: ShowDetail['nextEpisode'], lang: Language, now: Date = new Date()): { lead: string; episode: string; when: string } | null {
  if (!next) return null;
  const when = [airDay(next.airDate, lang, now), airLabel(next.airDate, lang, now)?.text.toLowerCase()].filter(Boolean).join(' · ');
  return {
    lead: airText(lang).next,
    episode: `${episodeCode(next.seasonNumber, next.episodeNumber)}${next.title ? ` · ${next.title}` : ''}`,
    when,
  };
}

/** What a row of an episode that is not here shows: title, its date and how far off, where fetching it is. */
export function missingRow(ep: UpcomingEpisode, fetch: EpisodeFetch | undefined, lang: Language, now: Date = new Date()): { title: string; overview: string; pills: Pill[]; state: Pill | null; noPicture: string } {
  const text = airText(lang);
  const day = airDay(ep.airDate, lang, now);
  const when = airLabel(ep.airDate, lang, now);
  return {
    // Same as the episodes that are here in the app: "S02E09 · Title".
    title: `${episodeCode(ep.seasonNumber, ep.episodeNumber)}${ep.title ? ` · ${ep.title}` : ''}`,
    overview: ep.overview ?? text.noOverview,
    pills: ([day ? { text: day, tone: 'date' } : null, when ? { text: when.text, tone: when.tone } : null] as (Pill | null)[]).filter((p): p is Pill => p !== null),
    state: missingLabel(ep.airDate, fetch, lang, now),
    noPicture: text.noPicture,
  };
}

/** The line over a season's episodes: "11 episodes · 8 on the server" with a label, or just the count. */
export function seasonLine(season: SeasonSummary, lang: Language, count: string, now: Date = new Date()): { text: string; badge: Pill | null } {
  const badge = seasonBadge(season, lang, now);
  return {
    text: season.missingCount ? airText(lang).ofTotal(season.episodeCount, season.totalCount ?? season.episodeCount) : count,
    badge,
  };
}

/** The seasons with something here (for marking watched or deleting); announced ones have nothing yet. */
export function seasonsHere<T extends { id: number | null }>(seasons: T[]): (T & { id: number })[] {
  return seasons.filter((s): s is T & { id: number } => s.id !== null);
}

export type { EpisodeFetch };
