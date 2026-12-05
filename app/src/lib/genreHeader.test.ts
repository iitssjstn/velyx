import { describe, expect, it } from 'vitest';
import { genreHeaderFolded, genreHeaderLine } from './genreHeader';

describe('genreHeaderFolded', () => {
  it('folds when a title gets the focus and unfolds when the filters do', () => {
    expect(genreHeaderFolded(false, 'title', true, true)).toBe(true);
    expect(genreHeaderFolded(true, 'title', true, true)).toBe(true);
    expect(genreHeaderFolded(true, 'filters', true, true)).toBe(false);
  });
  it('never folds on a phone or on the list of genres', () => {
    expect(genreHeaderFolded(false, 'title', false, true)).toBe(false);
    expect(genreHeaderFolded(false, 'title', true, false)).toBe(false);
  });
});

describe('genreHeaderLine', () => {
  it('joins what is known', () => {
    expect(genreHeaderLine(['Action', 'Your library', 'Movies'])).toBe('Action · Your library · Movies');
    expect(genreHeaderLine([undefined, 'Seerr catalog', 'TV Shows'])).toBe('Seerr catalog · TV Shows');
  });
});
