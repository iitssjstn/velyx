import { describe, expect, it } from 'vitest';
import { MUSIC_FAST_STEP, MUSIC_STEP, initialMusicTvState, musicButtons, pressMusicKey, type MusicTvState } from './tvMusicRemote';
import { remoteKey, type RemoteKey } from './tvRemote';

const buttons = musicButtons({ devices: true });
const ctx = { buttons, queueLength: 3 };
const press = (state: MusicTvState, ...keys: RemoteKey[]) => {
  let s = state;
  let last = pressMusicKey(s, keys[0]!, ctx);
  for (const key of keys) {
    last = pressMusicKey(s, key, ctx);
    s = last.state;
  }
  return last;
};

describe('music on a TV remote', () => {
  it('plays, pauses and jumps with nothing open, like the film player', () => {
    const start = initialMusicTvState();
    expect(press(start, 'ok').action).toEqual({ type: 'toggle' });
    expect(press(start, 'right').action).toEqual({ type: 'seek', by: MUSIC_STEP });
    expect(press(start, 'left').action).toEqual({ type: 'seek', by: -MUSIC_STEP });
    expect(press(start, 'ok').state.open).toBe('none');
  });

  it('the media keys work whatever is open', () => {
    for (const open of ['none', 'bar', 'queue'] as const) {
      const s = { ...initialMusicTvState(), open };
      expect(press(s, 'playpause').action).toEqual({ type: 'toggle' });
      expect(press(s, 'forward').action).toEqual({ type: 'seek', by: MUSIC_FAST_STEP });
      expect(press(s, 'rewind').action).toEqual({ type: 'seek', by: -MUSIC_FAST_STEP });
      expect(press(s, 'nexttrack').action).toEqual({ type: 'next' });
      expect(press(s, 'prevtrack').action).toEqual({ type: 'previous' });
    }
    expect(remoteKey(87)).toBe('nexttrack');
    expect(remoteKey(88)).toBe('prevtrack');
  });

  it('↓ or ↑ brings up the row on the play button; the arrows move along it and OK presses', () => {
    const up = press(initialMusicTvState(), 'down');
    expect(up.state.open).toBe('bar');
    expect(buttons[up.state.focus]).toBe('play');
    expect(up.action).toBeNull();
    expect(press(initialMusicTvState(), 'up').state.open).toBe('bar');
    expect(press(initialMusicTvState(), 'down', 'ok').action).toEqual({ type: 'toggle' });
    expect(press(initialMusicTvState(), 'down', 'right', 'ok').action).toEqual({ type: 'next' });
    expect(press(initialMusicTvState(), 'down', 'left', 'ok').action).toEqual({ type: 'previous' });
    expect(press(initialMusicTvState(), 'down', 'left', 'left', 'ok').action).toEqual({ type: 'shuffle' });
    expect(press(initialMusicTvState(), 'down', 'right', 'right', 'ok').action).toEqual({ type: 'repeat' });
    expect(press(initialMusicTvState(), 'down', 'right', 'right', 'right', 'right', 'ok').action).toEqual({ type: 'devices' });
    // The row stays up after a press, and does not run past its ends.
    expect(press(initialMusicTvState(), 'down', 'ok').state.open).toBe('bar');
    expect(buttons[press(initialMusicTvState(), 'down', 'left', 'left', 'left', 'left').state.focus]).toBe('shuffle');
  });

  it('↑, ↓ or Back put the row away; Back with nothing open is left to the app', () => {
    for (const key of ['up', 'down', 'back'] as const) expect(press(initialMusicTvState(), 'down', key).state.open).toBe('none');
    const back = press(initialMusicTvState(), 'back');
    expect(back.handled).toBe(false);
  });

  it('the queue: ↑/↓ through it, OK plays that track, Back returns to the queue button', () => {
    const open = press(initialMusicTvState(), 'down', 'right', 'right', 'right', 'ok');
    expect(open.state.open).toBe('queue');
    expect(open.state.item).toBe(0);
    const picked = press(open.state, 'down', 'down', 'down', 'ok');
    expect(picked.action).toEqual({ type: 'jump', index: 2 });
    expect(picked.state.open).toBe('none');
    const back = press(open.state, 'back');
    expect(back.state.open).toBe('bar');
    expect(buttons[back.state.focus]).toBe('queue');
    // An empty queue: OK goes back to the row.
    expect(pressMusicKey(open.state, 'ok', { buttons, queueLength: 0 }).state.open).toBe('bar');
  });

  it('the devices button only when there are devices to play on', () => {
    expect(musicButtons()).not.toContain('devices');
    expect(musicButtons({ devices: true })).toContain('devices');
  });
});
