/**
 * Whether the server answers at all. A short gap (vidalune.com or the server is updated, the network
 * hiccups) is not an error to show: requests are tried again, and a small notice says so when it
 * takes longer (see ConnectionNotice).
 */

/**
 * No answer from the server itself: nothing at all (status 0), or what stands in front of it says it
 * is away for a moment: a reverse proxy (its own page, not JSON) or the Vidalune relay. An error of
 * the server itself (JSON without `relay`) is an answer.
 */
export function isUnreachable(status: number, data: unknown): boolean {
  if (status === 0) return true;
  if (status < 502 || status > 504) return false;
  if (!data || typeof data !== 'object') return true;
  const relay = (data as { relay?: unknown }).relay;
  return relay === 'offline' || relay === 'busy' || relay === 'failed';
}

/** How often a request without an answer is tried again (about twenty seconds), and the pause before each try. */
export const UNREACHABLE_TRIES = 8;
export const retryPause = (count: number) => Math.min(1000 * (count + 1), 3000);

let lost = false;
const listeners = new Set<() => void>();

export const connection = {
  /** Called after every request: whether the server answered (whatever it said). */
  report(answered: boolean): void {
    if (lost === !answered) return;
    lost = !answered;
    for (const listener of [...listeners]) listener();
  },
  isLost: (): boolean => lost,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
