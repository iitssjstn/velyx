/**
 * The fill of *Next episode* during the countdown (same logic as the app): one glide from where it is
 * to full over the seconds that are left, instead of one step per tick. The timer ticks a little
 * later than each second, so per-tick steps stopped for a moment every second.
 */

/** How far the countdown has filled the button, in percent. */
export function countdownPercent(countdown: number, total: number): number {
  return Math.min(100, Math.max(0, ((total - countdown) / Math.max(1, total)) * 100));
}

/** How long the glide to full lasts: the seconds that are left. */
export function glideMs(countdown: number): number {
  return Math.max(0, countdown) * 1000;
}

/** Where a glide that started at `from` percent (lasting `duration` ms) is after `elapsed` ms. */
export function glideAt(from: number, duration: number, elapsed: number): number {
  if (duration <= 0) return 100;
  return Math.min(100, from + ((100 - from) * Math.max(0, elapsed)) / duration);
}

/**
 * Whether the countdown jumped away from the glide (restarted, or set to another number); a timer
 * that runs a little late is not a jump. `remainingMs` is what is left of the glide.
 */
export function countdownJumped(countdown: number, remainingMs: number): boolean {
  const behind = countdown * 1000 - remainingMs;
  return behind < -500 || behind > 2500;
}
