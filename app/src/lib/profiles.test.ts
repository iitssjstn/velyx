import { describe, expect, it } from 'vitest';
import { createProfileGate, needPinNames, pinInput, profileBody, profileColor, profileFacts, profileInitial, validPin } from './profiles';

describe('profiles', () => {
  it('asks who is watching once per start, only with more than one profile', () => {
    const gate = createProfileGate();
    expect(gate.shouldAsk(null)).toBe(false);
    expect(gate.shouldAsk({ count: 1 })).toBe(false);
    expect(gate.shouldAsk({ count: 3 })).toBe(true);
    gate.done();
    expect(gate.shouldAsk({ count: 3 })).toBe(false);
    gate.reset();
    expect(gate.shouldAsk({ count: 3 })).toBe(true);
  });

  it('keeps a PIN to 4 digits', () => {
    expect(pinInput('12a3 45')).toBe('1234');
    expect(validPin('1234')).toBe(true);
    expect(validPin('123')).toBe(false);
  });

  it('shows a picture and what a profile is', () => {
    expect(profileInitial(' noor')).toBe('N');
    expect(profileInitial('')).toBe('?');
    expect(profileColor('nope')).toBe(profileColor('violet'));
    const t = (k: string, p?: Record<string, string | number>) => (k === 'profiles.kids' ? `Kids ${p!.age}+` : k === 'profiles.main' ? 'Main' : 'PIN');
    expect(profileFacts({ main: false, maxAge: 9, hasPin: true }, t)).toBe('Kids 9+ · PIN');
    expect(profileFacts({ main: true, maxAge: null, hasPin: false }, t)).toBe('Main');
  });

  it('sends what changed, never an age for the main profile', () => {
    expect(profileBody({ name: ' Sam ', color: 'blue', maxAge: 6, pin: '1234', removePin: false }, false)).toEqual({ name: 'Sam', color: 'blue', maxAge: 6, pin: '1234' });
    expect(profileBody({ name: 'Me', color: 'violet', maxAge: 6, pin: '', removePin: true }, true)).toEqual({ name: 'Me', color: 'violet', pin: null });
    expect(profileBody({ name: 'Me', color: 'violet', maxAge: null, pin: '', removePin: false }, false)).toEqual({ name: 'Me', color: 'violet', maxAge: null });
  });
});

describe('needPinNames', () => {
  it('names the profiles a kids profile could switch to without a PIN', () => {
    const profiles = [{ id: 1, name: 'Justin' }, { id: 2, name: 'Sam' }, { id: 3, name: 'Noor' }];
    expect(needPinNames({ profiles, needPin: [1, 2] })).toEqual(['Justin', 'Sam']);
    expect(needPinNames({ profiles, needPin: [] })).toEqual([]);
    expect(needPinNames({ profiles })).toEqual([]);
  });
});
