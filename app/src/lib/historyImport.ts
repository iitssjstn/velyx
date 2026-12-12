/** Admin → Integrations → "Bring your watch history" (Plex or Jellyfin), as on the website. */
export type HistorySource = 'plex' | 'jellyfin';
export interface HistoryUser {
  id: string;
  name: string;
  /** Watched and resume points; false = only what was watched (Plex users other than the owner). */
  full: boolean;
}
export interface HistoryTarget {
  id: number;
  name: string;
  profileOf: string | null;
}
export interface HistoryResult {
  from: string;
  to: number;
  movies: number;
  episodes: number;
  inProgress: number;
  unchanged: number;
  missing: number;
  missingTitles: string[];
}

export const SOURCE_NAMES: Record<HistorySource, string> = { plex: 'Plex', jellyfin: 'Jellyfin' };

/** The Vidalune account or profile with the same name as the person on the other server (an account before a profile). */
export function guessTarget(name: string, targets: HistoryTarget[]): number | null {
  const key = name.trim().toLowerCase();
  const hit = targets.find((t) => !t.profileOf && t.name.toLowerCase() === key) ?? targets.find((t) => t.name.toLowerCase() === key);
  return hit?.id ?? null;
}

/** Who gets whose history: only the people with a choice. */
export function chosenPairs(pairs: Record<string, number | null>): Array<{ from: string; to: number }> {
  return Object.entries(pairs)
    .filter((entry): entry is [string, number] => entry[1] !== null)
    .map(([from, to]) => ({ from, to }));
}

/** Address and token filled in well enough to ask. */
export function canAsk(url: string, token: string): boolean {
  return /^https?:\/\/\S+/i.test(url.trim()) && token.trim().length >= 8;
}
