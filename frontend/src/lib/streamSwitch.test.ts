import { describe, expect, it } from 'vitest';
import { carryPosition, nextSwitch, showsPlainSpinner, switchLabel } from './streamSwitch';

describe('loading note while the stream changes', () => {
  it('shows from the start and goes when the new stream is ready', () => {
    let s = nextSwitch(null, { type: 'start', reason: 'voices' });
    expect(s).toEqual({ reason: 'voices', loading: false });
    // The old stream still says it is ready: the note stays.
    s = nextSwitch(s, { type: 'ready' });
    expect(s).not.toBeNull();
    s = nextSwitch(s, { type: 'loading' });
    s = nextSwitch(s, { type: 'ready' });
    expect(s).toBeNull();
  });

  it('goes at once when nothing new had to load, or when it failed', () => {
    const s = nextSwitch(null, { type: 'start', reason: 'audio' });
    expect(nextSwitch(s, { type: 'done' })).toBeNull();
    expect(nextSwitch(s, { type: 'failed' })).toBeNull();
  });

  it('does nothing when no change is going on', () => {
    expect(nextSwitch(null, { type: 'loading' })).toBeNull();
    expect(nextSwitch(null, { type: 'ready' })).toBeNull();
  });

  it('says what it does', () => {
    expect(switchLabel('voices')).toBe('player.switching.voices');
    expect(switchLabel('seek')).toBe('player.switching.seek');
  });

  it('shows only one loading circle while a note is up', () => {
    const s = nextSwitch(null, { type: 'start', reason: 'audio' });
    expect(showsPlainSpinner(true, s)).toBe(false);
    expect(showsPlainSpinner(true, true)).toBe(false);
    expect(showsPlainSpinner(true, null)).toBe(true);
    expect(showsPlainSpinner(true, false)).toBe(true);
    expect(showsPlainSpinner(false, null)).toBe(false);
  });
});

describe('the place in the film while the stream changes', () => {
  it('keeps the spot held by a change still under way, then where the new stream goes, then the player', () => {
    // Changed again before the new stream played (it says 0): still 50.
    expect(carryPosition(50, null, 0)).toBe(50);
    expect(carryPosition(50, 12, 0)).toBe(50);
    // The new stream is going to 50 but has not got there yet.
    expect(carryPosition(null, 50, 0)).toBe(50);
    // Nothing changing: where the player is.
    expect(carryPosition(null, null, 73)).toBe(73);
  });
});
