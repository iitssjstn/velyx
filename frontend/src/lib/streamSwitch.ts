/**
 * The loading note while the player changes to a new stream (other voices, another audio track, a seek
 * in a stream the server converts): the player stops where it was and says what it is doing, until
 * the new stream really plays (also another quality). The same rules on the website, the phone and the TV.
 */

export type SwitchReason = 'voices' | 'audio' | 'sound' | 'seek' | 'load' | 'quality';

export interface Switching {
  reason: SwitchReason;
  /** The new stream has started loading: from now on, being ready means it is the new one. */
  loading: boolean;
}

export type SwitchEvent = { type: 'start'; reason: SwitchReason } | { type: 'loading' } | { type: 'ready' } | { type: 'done' } | { type: 'failed' };

/**
 * What the note does on an event. It shows from `start`; the old stream may still say it is ready, so
 * only a `ready` after the new one began `loading` ends it. `done` ends it at once (the player changed
 * without a new stream), `failed` too (the player shows why).
 */
export function nextSwitch(state: Switching | null, event: SwitchEvent): Switching | null {
  switch (event.type) {
    case 'start':
      return { reason: event.reason, loading: false };
    case 'loading':
      return state ? { ...state, loading: true } : null;
    case 'ready':
      return state?.loading ? null : state;
    case 'done':
    case 'failed':
      return null;
  }
}

/** The words for each reason (a key of the texts). */
export function switchLabel(reason: SwitchReason): `player.switching.${SwitchReason}` {
  return `player.switching.${reason}`;
}

/**
 * Whether the player shows its own plain loading circle. Not while a note with words is up (a change of
 * stream, waiting for the connection): that note already has a circle, and two would be shown at once.
 */
export function showsPlainSpinner(loading: boolean, note: Switching | boolean | null): boolean {
  return loading && !note;
}

/**
 * Where a new stream starts, and what is saved, while the stream changes: the spot held since the change
 * began (a second change before the new stream played keeps it), else the spot the new stream is about
 * to go to, else where the player is. The player of a new stream says 0 until it got there, so taking
 * its word would start the film over and save 0 (the place in the film lost).
 */
export function carryPosition(held: number | null, going: number | null, now: number): number {
  return held ?? going ?? now;
}
