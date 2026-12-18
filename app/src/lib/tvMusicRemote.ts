/**
 * "Now playing" for music on Android TV / Google TV, operated with the remote the same way as the
 * film player (lib/tvRemote.ts): with nothing open OK plays/pauses and ←/→ jump, ↑/↓ bring up the row
 * of buttons (and put it away again), Back closes what is open and then leaves the screen. The queue
 * opens from the row: ↑/↓ through it, OK plays that track, Back returns to the row.
 */

import type { RemoteKey } from './tvRemote';

/** How far ←/→ jump in a track (the fast-forward and rewind keys jump further). */
export const MUSIC_STEP = 10;
export const MUSIC_FAST_STEP = 30;
/** How long the row of buttons stays up without a key. */
export const MUSIC_ROW_MS = 6000;

export type MusicButton = 'shuffle' | 'previous' | 'play' | 'next' | 'repeat' | 'queue' | 'devices';

/** The buttons in the row, in order: the devices only when there are other devices to play on. */
export function musicButtons({ devices = false }: { devices?: boolean } = {}): MusicButton[] {
  return ['shuffle', 'previous', 'play', 'next', 'repeat', 'queue', ...(devices ? (['devices'] as const) : [])];
}

export interface MusicTvState {
  /** Nothing chosen, the row of buttons, or the queue. */
  open: 'none' | 'bar' | 'queue';
  /** The button with the focus in the row. */
  focus: number;
  /** The track with the focus in the queue (0 = the first after the one playing). */
  item: number;
}

export const initialMusicTvState = (): MusicTvState => ({ open: 'none', focus: 2, item: 0 });

export type MusicTvAction =
  | { type: 'toggle' }
  | { type: 'seek'; by: number }
  | { type: 'previous' }
  | { type: 'next' }
  | { type: 'shuffle' }
  | { type: 'repeat' }
  | { type: 'devices' }
  | { type: 'jump'; index: number };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * What a key does: the new state, what the player should do (or null), and whether the key was used.
 * An unused Back is left to the app: it closes the screen (the music plays on).
 */
export function pressMusicKey(
  state: MusicTvState,
  key: RemoteKey,
  ctx: { buttons: MusicButton[]; queueLength: number },
): { state: MusicTvState; action: MusicTvAction | null; handled: boolean } {
  const s = { ...state };
  const done = (action: MusicTvAction | null = null) => ({ state: s, action, handled: true });
  // The remote's media keys work whatever is open.
  if (key === 'playpause') return done({ type: 'toggle' });
  if (key === 'forward' || key === 'rewind') return done({ type: 'seek', by: key === 'forward' ? MUSIC_FAST_STEP : -MUSIC_FAST_STEP });
  if (key === 'nexttrack') return done({ type: 'next' });
  if (key === 'prevtrack') return done({ type: 'previous' });

  if (s.open === 'queue') {
    const last = Math.max(0, ctx.queueLength - 1);
    if (key === 'up') s.item = clamp(s.item - 1, 0, last);
    else if (key === 'down') s.item = clamp(s.item + 1, 0, last);
    else if (key === 'back' || key === 'left' || key === 'right') {
      s.open = 'bar';
      s.focus = Math.max(0, ctx.buttons.indexOf('queue'));
    } else if (key === 'ok') {
      if (ctx.queueLength === 0) {
        s.open = 'bar';
        return done();
      }
      s.open = 'none';
      return done({ type: 'jump', index: s.item });
    }
    return done();
  }

  if (s.open === 'bar') {
    const { buttons } = ctx;
    s.focus = clamp(s.focus, 0, buttons.length - 1);
    if (key === 'left') s.focus = clamp(s.focus - 1, 0, buttons.length - 1);
    else if (key === 'right') s.focus = clamp(s.focus + 1, 0, buttons.length - 1);
    else if (key === 'up' || key === 'down' || key === 'back') s.open = 'none';
    else if (key === 'ok') {
      const button = buttons[s.focus];
      if (button === 'play') return done({ type: 'toggle' });
      if (button === 'previous' || button === 'next' || button === 'shuffle' || button === 'repeat' || button === 'devices') return done({ type: button });
      if (button === 'queue') {
        s.open = 'queue';
        s.item = 0;
      }
    }
    return done();
  }

  // Nothing open: the keys play and jump, as in the film player.
  if (key === 'ok') return done({ type: 'toggle' });
  if (key === 'left' || key === 'right') return done({ type: 'seek', by: key === 'left' ? -MUSIC_STEP : MUSIC_STEP });
  if (key === 'up' || key === 'down') {
    s.open = 'bar';
    s.focus = Math.max(0, ctx.buttons.indexOf('play'));
    return done();
  }
  return { state: s, action: null, handled: false };
}
