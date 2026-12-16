import { episodeCode, formatRuntime } from './format';
import type { Translate } from './i18n';
import type { EpisodeSummary, Person } from './types';

/** The line under a title on the TV detail page: its facts with dots between, without empty ones. */
export function factLine(parts: (string | number | null | undefined | false)[]): string {
  return parts.filter((p) => p !== null && p !== undefined && p !== false && String(p).trim() !== '').map(String).join(' • ');
}

/** Age rating as "AL" (all ages) or "12+", the same whatever country it came from (same as the website). */
/** "4K HDR", "1080p", "4K Dolby Vision" for the facts line, as on the website; null when not analysed. */
export function videoLabel(file: { width: number | null; height: number | null; videoRange?: string | null } | null | undefined): string | null {
  if (!file) return null;
  const { width, height } = file;
  const size = !width || !height ? null
    : width >= 3800 || height >= 2100 ? '4K'
    : width >= 2500 || height >= 1400 ? '1440p'
    : width >= 1900 || height >= 1000 ? '1080p'
    : width >= 1200 || height >= 700 ? '720p'
    : height >= 560 ? '576p'
    : `${height}p`;
  const range = !file.videoRange || file.videoRange === 'SDR' ? null : file.videoRange === 'DV' ? 'Dolby Vision' : file.videoRange === 'HDR10' ? 'HDR' : file.videoRange;
  return [size, range].filter(Boolean).join(' ') || null;
}

export function ageLabel(minAge: number | null | undefined): string | null {
  if (minAge === null || minAge === undefined) return null;
  return minAge === 0 ? 'AL' : `${minAge}+`;
}

/** "S01E02 · 52m" under an episode on the TV detail page. */
export function episodeFacts(e: EpisodeSummary): string {
  const runtime = formatRuntime(e.runtime ?? (e.durationSec ? Math.round(e.durationSec / 60) : null));
  return [episodeCode(e.seasonNumber, e.episodeNumber), runtime].filter(Boolean).join(' · ');
}

/** One line of the "About" block on a TV detail page: "Genres  Drama, Crime". */
export interface AboutFact {
  label: string;
  value: string;
}

interface AboutSource {
  title: string;
  originalTitle?: string | null;
  genres: { name: string }[];
  director?: string | null;
  network?: string | null;
  crew?: Person[];
}

/** What the "About" block lists under the story: genres, who made it, the network and the original title. */
export function aboutFacts(d: AboutSource, t: Translate): AboutFact[] {
  const creators = (d.crew ?? []).filter((p) => p.role === 'Creator').map((p) => p.name);
  const facts: (AboutFact | null)[] = [
    d.genres.length ? { label: t('detail.genres'), value: d.genres.map((g) => g.name).join(', ') } : null,
    d.director ? { label: t('detail.director'), value: d.director } : null,
    creators.length ? { label: t('detail.createdBy'), value: creators.join(', ') } : null,
    d.network ? { label: t('detail.network'), value: d.network } : null,
    d.originalTitle && d.originalTitle !== d.title ? { label: t('detail.originalTitle'), value: d.originalTitle } : null,
  ];
  return facts.filter((f): f is AboutFact => f !== null);
}

/** Initials for a cast member without a photo ("Cillian Murphy" → "CM"). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0]!.toUpperCase())
    .slice(0, 2)
    .join('');
}

/** The button under the TV episode row (reached with ↓): marks the chosen episode watched or not. */
export function episodeWatchButton(e: EpisodeSummary, t: Translate, watched = Boolean(e.progress?.completed)): { watched: boolean; text: string } {
  const code = episodeCode(e.seasonNumber, e.episodeNumber);
  return { watched, text: t(watched ? 'actions.episodeUnwatched' : 'actions.episodeWatched', { code }) };
}
