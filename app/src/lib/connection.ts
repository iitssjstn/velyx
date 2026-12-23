/**
 * The app's connection as the viewer sees it: fine, the device is offline, or the device is online
 * but the Vidalune server does not answer (down, restarting, or out of reach on this network).
 */
export type Connection = 'ok' | 'offline' | 'unreachable';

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
/** One that took too long already waited fifteen seconds each time. */
const TIMEOUT_TRIES = 2;
/** Whether a failed question is asked again: only when nothing answered (an error of the server is final). */
export function askAgain(count: number, err: unknown): boolean {
  const e = err as { status?: number; message?: string } | null;
  return e?.status === 0 && count < (e.message === 'timeout' ? TIMEOUT_TRIES : UNREACHABLE_TRIES);
}
export const retryPause = (count: number) => Math.min(1000 * (count + 1), 3000);

/** `deviceOnline` null means not known yet (then only the server's answers count). */
export function connectionState(deviceOnline: boolean | null, serverReachable: boolean): Connection {
  if (deviceOnline === false) return 'offline';
  return serverReachable ? 'ok' : 'unreachable';
}

/** The message key for a request that got no answer ('timeout' when it took too long). */
export function noAnswerMessage(message: string): 'common.timeout' | 'common.unreachable' {
  return message === 'timeout' ? 'common.timeout' : 'common.unreachable';
}

/**
 * What to tell the viewer about a failed request: no answer (offline, timeout) in their language,
 * otherwise the server's own message (already in the account's language), or a general error.
 */
export function errorMessage(err: unknown, t: (key: 'common.timeout' | 'common.unreachable' | 'common.error') => string): string {
  const e = err as { status?: number; message?: string } | null;
  if (e?.status === 0) return t(noAnswerMessage(e.message ?? ''));
  const text = e?.message;
  return text && !text.startsWith('HTTP ') ? text : t('common.error');
}
