/**
 * The administrator's actions on a movie or show page (as the website's ⋯ menu): refresh its
 * metadata from TMDB, pick the right TMDB entry, and put it in a collection. The server's admin API
 * does the work; these are the requests and what follows from the answers.
 */

import type { ApiRequest } from './lists';
import type { MessageKey, Translate } from './i18n';

import { episodeCode } from './format';

export type TitleType = 'movie' | 'show';

/** What the server knows of how a title was recognised (in a movie's or show's details). */
export interface MatchInfo {
  status: 'pending' | 'matched' | 'unmatched' | 'manual';
  confidence: number | null;
  parsedTitle: string;
  parsedYear: number | null;
}

/** A collection a title belongs to: a movie series (auto) or one an administrator made (manual). */
export interface CollectionRef {
  id: number;
  name: string;
  kind: 'auto' | 'manual';
}

/** One TMDB entry to choose from (GET /api/admin/match/search). */
export interface MatchCandidate {
  id: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterPath: string | null;
  popularity: number;
  confidence: number;
}

/** The menu is for administrators only, on the phone and on the TV alike. */
export function managesTitles(user: { role: string } | null | undefined): boolean {
  return user?.role === 'admin';
}

/** Only digits, at most four, as typed in the year field. */
export function yearInput(text: string): string {
  return text.replace(/\D/g, '').slice(0, 4);
}

/** The search for TMDB entries; a year the server would refuse is left out. */
export function matchSearchPath(type: TitleType, query: string, year: string): string | null {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return null;
  const params = new URLSearchParams({ type, query: q.slice(0, 200) });
  const y = Number(year);
  if (/^\d{4}$/.test(year) && y >= 1870 && y <= 2100) params.set('year', year);
  return `/api/admin/match/search?${params.toString()}`;
}

export function matchRequest(type: TitleType, id: number, tmdbId: number): { path: string; body: Record<string, unknown> } {
  return { path: '/api/admin/match', body: { type, id, tmdbId } };
}

export function refreshPath(type: TitleType, id: number): string {
  return `/api/admin/refresh/${type}/${id}`;
}

/** Where Sonarr (a show) or Radarr (a movie) has this title; `url` is null when it is not connected or does not have it. */
export interface ArrLink {
  service: 'sonarr' | 'radarr';
  url: string | null;
}

export function arrLinkPath(type: TitleType, id: number): string {
  return `/api/admin/arr/link/${type}/${id}`;
}

/**
 * The menu row that opens the title in Sonarr or Radarr, or null for none: not on a TV (it has no
 * browser to open it in), and only with a web address.
 */
export function arrLinkRow(type: TitleType, link: ArrLink | undefined, tv: boolean): { label: 'adminItem.openInSonarr' | 'adminItem.openInRadarr'; url: string } | null {
  if (tv || !link?.url || !/^https?:\/\//i.test(link.url)) return null;
  return { label: type === 'show' ? 'adminItem.openInSonarr' : 'adminItem.openInRadarr', url: link.url };
}

/** What to say after refreshing: found on TMDB, or nothing that matched. */
export function refreshNotice(result: string): MessageKey {
  return result === 'matched' ? 'adminItem.refreshed' : 'adminItem.noMatch';
}

/**
 * A movie matched to another TMDB entry can be merged into a movie already in the library, so it
 * gets another id: then the page opens that one. A show keeps its id.
 */
export function matchedRoute(type: TitleType, oldId: number, newId: number): string | null {
  if (newId === oldId) return null;
  return type === 'movie' ? `/movie/${newId}` : `/show/${newId}`;
}

/** The collections an administrator made that the title is in (a movie series is not chosen by hand). */
export function manualIds(collections: CollectionRef[] | undefined): number[] {
  return (collections ?? []).filter((c) => c.kind === 'manual').map((c) => c.id);
}

export function collectionRequest(type: TitleType, id: number, collectionId: number, add: boolean): ApiRequest {
  if (add) return { method: 'POST', path: `/api/collections/${collectionId}/items`, body: type === 'movie' ? { movieId: id } : { showId: id } };
  return { method: 'DELETE', path: `/api/collections/${collectionId}/items/${type}/${id}` };
}

/** A line under a candidate: year, original title when it differs, and how sure the match is. */
export function candidateLine(c: Pick<MatchCandidate, 'title' | 'originalTitle' | 'year' | 'confidence'>): string {
  const parts: string[] = [];
  if (c.year) parts.push(String(c.year));
  if (c.originalTitle && c.originalTitle !== c.title) parts.push(c.originalTitle);
  parts.push(`${Math.round(Math.max(0, Math.min(1, c.confidence)) * 100)}%`);
  return parts.join(' · ');
}

/** What an administrator deletes from a title's page: the movie, the whole show, or one season. */
export type DeleteChoice = 'all' | number;
/** Within a chosen season: the whole season, or one episode (its id). */
export type EpisodeChoice = 'season' | number;

export interface DeleteResult {
  deleted: number;
  failed: { path: string | null; error: string | null }[];
  via: 'radarr' | 'sonarr' | null;
  request: 'cleared' | 'failed' | null;
}

/** The request for `POST /api/admin/titles/delete`. */
export function deleteRequest(
  type: TitleType,
  id: number,
  choice: DeleteChoice,
  episode: EpisodeChoice = 'season',
): { path: string; body: { type: TitleType; id: number; season?: number; episode?: number; confirm: true } } {
  const body =
    type !== 'show' || choice === 'all'
      ? { type, id, confirm: true as const }
      : episode === 'season'
        ? { type, id, season: choice, confirm: true as const }
        : { type, id, episode, confirm: true as const };
  return { path: '/api/admin/titles/delete', body };
}

/** Within a chosen season: the whole season first, then each episode that has a file here. */
export function episodeChoices(
  episodes: { id: number; seasonNumber: number; episodeNumber: number; title: string | null; fileId?: number | null }[],
  t: Translate,
): { value: EpisodeChoice; label: string }[] {
  const here = episodes.filter((e) => e.fileId != null);
  if (!here.length) return [];
  return [
    { value: 'season', label: t('adminItem.deleteWholeSeason') },
    ...here.map((e) => ({ value: e.id as EpisodeChoice, label: `${episodeCode(e.seasonNumber, e.episodeNumber)}${e.title ? ` · ${e.title}` : ''}` })),
  ];
}

/** The choices in the delete question: a movie has one; a show the whole show, then each season. */
export function deleteChoices(type: TitleType, seasons: { seasonNumber: number; name: string }[], t: Translate): { value: DeleteChoice; label: string }[] {
  if (type === 'movie') return [];
  return [{ value: 'all', label: t('adminItem.deleteWholeShow') }, ...seasons.map((s) => ({ value: s.seasonNumber as DeleteChoice, label: s.name || t('adminItem.seasonN', { n: s.seasonNumber }) }))];
}

/** The first failure, with the file's name, so it is clear which file it is about. */
export function failureText(f: { path: string | null; error: string | null }): string {
  const name = f.path?.split(/[\\/]/).filter(Boolean).pop();
  return name ? `${name}: ${f.error ?? ''}` : (f.error ?? '');
}

/** What to say afterwards: deleted, or which files could not be deleted. */
export function deleteNotice(r: DeleteResult, title: string, t: Translate): string {
  if (r.failed.length) return t('adminItem.deletedSome', { count: r.deleted, failed: r.failed.length, error: failureText(r.failed[0]) });
  return t('adminItem.deleted', { title });
}
