import { describe, expect, it } from 'vitest';
import { canAsk, chosenPairs, guessTarget } from './historyImport';

const targets = [
  { id: 1, name: 'justin', profileOf: null },
  { id: 5, name: 'Anna', profileOf: null },
  { id: 6, name: 'anna', profileOf: 'justin' },
  { id: 7, name: 'Sam', profileOf: 'justin' },
];

describe('history import', () => {
  it('matches people by name, an account before a profile', () => {
    expect(guessTarget('anna', targets)).toBe(5);
    expect(guessTarget(' SAM ', targets)).toBe(7);
    expect(guessTarget('guest', targets)).toBeNull();
  });
  it('only sends the people with a choice', () => {
    expect(chosenPairs({ '1': 1, '7': null, '9': 6 })).toEqual([{ from: '1', to: 1 }, { from: '9', to: 6 }]);
  });
  it('asks only with an address and a token', () => {
    expect(canAsk('http://plex:32400', 'abcdef1234')).toBe(true);
    expect(canAsk('plex:32400', 'abcdef1234')).toBe(false);
    expect(canAsk('http://plex:32400', 'short')).toBe(false);
  });
});
