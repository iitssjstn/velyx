/**
 * The end of an episode with a next one (as on the website): the picture shrinks into the top left
 * corner and keeps playing there, while a card for the next episode sits at the bottom right.
 */

import type { UpNextButton } from './tvRemote';

export interface NextEpisodeInfo {
  seasonNumber: number;
  episodeNumber: number;
  title: string | null;
  stillPath?: string | null;
  overview?: string | null;
  /** Minutes, from the metadata. */
  runtime?: number | null;
  /** Seconds, from the file (when the metadata has no runtime). */
  durationSec?: number | null;
}

export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where the small picture goes on a screen of `width` × `height`: 4 % from the left, 8 % from the
 * top (like the website), about a third of the screen on a TV and a bit larger on a phone, whose
 * screen is small. The picture keeps the screen's shape (the video is fitted inside it).
 */
export function shrunkFrame(width: number, height: number, tv: boolean): Frame {
  const scale = tv ? 0.5 : 0.44;
  return { left: Math.round(width * 0.04), top: Math.round(height * (tv ? 0.08 : 0.06)), width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** The episode's length in minutes: the metadata first, else the file. */
export function nextMinutes(next: NextEpisodeInfo): number | null {
  if (next.runtime && next.runtime > 0) return next.runtime;
  if (next.durationSec && next.durationSec > 0) return Math.round(next.durationSec / 60);
  return null;
}

/** How far the countdown has filled the button (0 to 1); 0 when nothing starts on its own. */
export function countdownFill(countdown: number | null, total: number): number {
  if (countdown === null) return 0;
  return Math.min(1, Math.max(0, (total - countdown) / Math.max(1, total)));
}

/**
 * One glide for the whole countdown: from where the fill is now to full, over the seconds that are
 * left, so it never waits for the timer's tick (each tick comes a little later than a second).
 */
export function countdownGlide(countdown: number): { toValue: number; duration: number } {
  return { toValue: 1, duration: Math.max(0, countdown) * 1000 };
}

/** How far a glide that started at `from` (lasting `duration` ms) is after `elapsed` ms. */
export function glideAt(from: number, duration: number, elapsed: number): number {
  if (duration <= 0) return 1;
  return Math.min(1, from + (1 - from) * Math.max(0, elapsed) / duration);
}

/**
 * Whether the countdown jumped away from the glide (restarted, or set to another number), so the
 * glide starts again; a timer that runs a little late is not a jump. `remainingMs` is what is left
 * of the glide.
 */
export function countdownJumped(countdown: number, remainingMs: number): boolean {
  const behind = countdown * 1000 - remainingMs;
  return behind < -500 || behind > 2500;
}

/**
 * The card's buttons from left to right (as on the website): *Next episode*, *Watch credits* while
 * the episode has not ended, and *Episodes* when the show is known.
 */
export function upNextButtons(ended: boolean, episodes: boolean): UpNextButton[] {
  return ['next', ...(ended ? [] : ['stay' as const]), ...(episodes ? ['episodes' as const] : [])];
}

/** The buttons of the card at the end of a movie: *Play* (with a suggestion), *Watch credits*, ✕ (leave). */
export function movieEndButtons(suggestion: boolean): UpNextButton[] {
  return [...(suggestion ? ['next' as const] : []), 'stay', 'leave'];
}

/**
 * Whether "Skip credits" (or intro, recap) may show: never while the next-episode card is there,
 * also not while the picture is small; the card has its own *Watch credits*.
 */
export function skipOffered(asked: boolean, upNext: boolean): boolean {
  return asked && !upNext;
}
