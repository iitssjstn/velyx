import { afterEach, describe, expect, it } from 'vitest';
import { markProfileChosen, profileColor, shouldAskProfile, validPin } from './profiles';

afterEach(() => sessionStorage.clear());

describe('profiles', () => {
  it('asks who is watching once per tab, only with more than one profile', () => {
    expect(shouldAskProfile(null)).toBe(false);
    expect(shouldAskProfile({ count: 1 })).toBe(false);
    expect(shouldAskProfile({ count: 2 })).toBe(true);
    markProfileChosen();
    expect(shouldAskProfile({ count: 2 })).toBe(false);
  });

  it('knows a PIN and a colour', () => {
    expect(validPin('1234')).toBe(true);
    expect(validPin('123')).toBe(false);
    expect(validPin('12a4')).toBe(false);
    expect(profileColor('unknown')).toBe(profileColor('violet'));
  });
});
