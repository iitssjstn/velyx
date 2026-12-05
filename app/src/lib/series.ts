import { episodeCode } from './format';
import type { Translate } from './i18n';
import { resumePoint } from './playback';
import { resumeHref } from './resume';
import type { Progress } from './types';

export interface SeriesAction {
  label: string;
  href: string;
  /** Only when resuming: the episode from the beginning. */
  startOverHref: string | null;
}

/**
 * The series page's main button, as on the website: resume an episode in progress, play the next
 * one, start the first ("Play S01E01", never "Continue" when nothing was watched), or watch again.
 */
export function seriesAction(
  show: { upNext: { id: number; seasonNumber: number; episodeNumber: number; progress: Progress | null } | null; watchedCount: number; episodeCount: number },
  t: Translate,
): SeriesAction | null {
  const up = show.upNext;
  if (!up) return null;
  const code = episodeCode(up.seasonNumber, up.episodeNumber);
  const fromStart = `/play/episode/${up.id}?t=0`;
  if (resumePoint(up.progress) !== null) return { label: t('show.resume', { code }), href: resumeHref('episode', up.id), startOverHref: fromStart };
  const all = show.episodeCount > 0 && show.watchedCount >= show.episodeCount;
  const key = all ? 'show.watchAgain' : show.watchedCount > 0 ? 'show.playNext' : 'show.play';
  return { label: t(key, { code }), href: fromStart, startOverHref: null };
}
