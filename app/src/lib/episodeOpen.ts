import { resumeHref } from './resume';

/** Where tapping an episode goes: nowhere for a file that cannot be read, a fresh start for a watched one, else resume. */
export function episodeTarget(e: { id: number; unreadable?: boolean; progress?: { completed: boolean } | null }): string | null {
  if (e.unreadable) return null;
  return e.progress?.completed ? `/play/episode/${e.id}?t=0` : resumeHref('episode', e.id);
}
