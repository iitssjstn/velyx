import type { SubtitleOption } from './playback';

/** What Bazarr can do for a subtitle: search again, sync it with the sound, or translate it. */
export type ImproveAction = 'search' | 'sync' | 'translate';
export const IMPROVE_ACTIONS: ImproveAction[] = ['search', 'sync', 'translate'];

export interface ImproveJob {
  action: ImproveAction;
  state: 'running' | 'done' | 'failed';
  language: string | null;
  subtitle: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}

/** GET /api/media/:id/subtitles/improve: whether Bazarr can help with this file, and what it is doing. */
export interface ImproveInfo {
  available: boolean;
  reason?: 'off' | 'unknown';
  languages?: Array<{ code: string; name: string }>;
  subtitles?: Array<{ key: string; label: string; language: string | null }>;
  job: ImproveJob | null;
  /** The subtitle a finished job made or synced, to switch to. */
  result: SubtitleOption | null;
}

export interface ImproveChoice {
  action: ImproveAction;
  language: string;
  subtitle: string;
}

/** The language to start with: the viewer's own when Bazarr has it, else the first Bazarr offers. */
export function startLanguage(languages: Array<{ code: string }>, wanted: string | null | undefined): string {
  const short = wanted?.toLowerCase().slice(0, 2);
  return languages.find((l) => l.code.toLowerCase() === short)?.code ?? languages[0]?.code ?? '';
}

/** The languages a choice can go to: for a translation, not the subtitle's own language. */
export function targetLanguages(info: ImproveInfo, choice: Pick<ImproveChoice, 'action' | 'subtitle'>): Array<{ code: string; name: string }> {
  const languages = info.languages ?? [];
  if (choice.action !== 'translate') return languages;
  const from = info.subtitles?.find((s) => s.key === choice.subtitle);
  return languages.filter((l) => l.code !== from?.language);
}

/** The choice made whole: a subtitle and a language that exist for it (the first ones otherwise). */
export function fitChoice(info: ImproveInfo, choice: ImproveChoice, wanted?: string | null): ImproveChoice {
  const subs = info.subtitles ?? [];
  const subtitle = subs.some((s) => s.key === choice.subtitle) ? choice.subtitle : (subs[0]?.key ?? '');
  const targets = targetLanguages(info, { action: choice.action, subtitle });
  const language = targets.some((l) => l.code === choice.language) ? choice.language : startLanguage(targets, wanted);
  return { action: choice.action, subtitle, language };
}

/** Whether a choice can start: nothing running, and the subtitle and language it needs are there. */
export function canStart(info: ImproveInfo, choice: ImproveChoice): boolean {
  if (info.job?.state === 'running') return false;
  if (choice.action !== 'search' && !info.subtitles?.some((s) => s.key === choice.subtitle)) return false;
  if (choice.action !== 'sync' && !targetLanguages(info, choice).some((l) => l.code === choice.language)) return false;
  return true;
}

/** What is sent to the server to start a choice. */
export function improveBody(choice: ImproveChoice): { action: ImproveAction; language?: string; subtitle?: string } {
  return {
    action: choice.action,
    ...(choice.action !== 'sync' ? { language: choice.language } : {}),
    ...(choice.action !== 'search' ? { subtitle: choice.subtitle } : {}),
  };
}

/** The item after `current` in `list` (after the last: the first again). */
export function nextOf<T>(list: T[], current: T): T {
  const at = list.indexOf(current);
  return list[(at + 1) % list.length] ?? current;
}

/** One line of the TV's "Improve" tab: OK changes the action, the subtitle or the language, or starts. */
export type ImproveLine = 'action' | 'subtitle' | 'language' | 'start';

export function improveLines(action: ImproveAction): ImproveLine[] {
  return ['action', ...(action !== 'search' ? (['subtitle'] as const) : []), ...(action !== 'sync' ? (['language'] as const) : []), 'start'];
}

/**
 * What to tell the viewer about a job they saw running (`seen`: its start time), now that the server
 * answers: nothing yet, the subtitle to switch to, done without one, or what went wrong.
 */
export function jobOutcome(info: ImproveInfo | undefined, seen: number | null): { kind: 'none' } | { kind: 'result'; option: SubtitleOption; action: ImproveAction } | { kind: 'nothing' } | { kind: 'failed'; error: string } {
  const job = info?.job;
  if (!job || seen === null || job.startedAt !== seen || job.state === 'running') return { kind: 'none' };
  if (job.state === 'failed') return { kind: 'failed', error: job.error ?? '' };
  return info?.result ? { kind: 'result', option: info.result, action: job.action } : { kind: 'nothing' };
}

/** The player's subtitles with what Bazarr made: a synced one replaces the old (a new address), a new one is added. */
export function withImproved(list: SubtitleOption[], option: SubtitleOption): SubtitleOption[] {
  return list.some((s) => s.key === option.key) ? list.map((s) => (s.key === option.key ? option : s)) : [...list, option];
}
