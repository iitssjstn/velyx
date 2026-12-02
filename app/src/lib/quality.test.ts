import { describe, expect, it } from 'vitest';
import { QUALITIES, isQuality, nextQuality, qualityName, qualityText } from './quality';

const names = { auto: 'Automatic', original: 'Original' };

describe('quality', () => {
  it('cycles through every choice and back to Automatic', () => {
    let q: (typeof QUALITIES)[number] = QUALITIES[0];
    const seen: (typeof QUALITIES)[number][] = [q];
    for (let i = 1; i < QUALITIES.length; i++) seen.push((q = nextQuality(q)));
    expect(seen).toEqual(['auto', 'original', '1080p', '720p', '480p']);
    expect(nextQuality('480p')).toBe('auto');
  });

  it('knows its values', () => {
    expect(isQuality('720p')).toBe(true);
    expect(isQuality('4k')).toBe(false);
    expect(isQuality(undefined)).toBe(false);
  });

  it('shows what Automatic came down to, and a size that could not be made', () => {
    expect(qualityName('1080p', names)).toBe('1080p');
    expect(qualityText('auto', { choice: 'auto', applied: '720p', limited: false }, names)).toBe('Automatic (720p)');
    expect(qualityText('auto', { choice: 'auto', applied: 'original', limited: false }, names)).toBe('Automatic (Original)');
    expect(qualityText('480p', { choice: '480p', applied: 'original', limited: true }, names)).toBe('480p (Original)');
    expect(qualityText('720p', { choice: '720p', applied: '720p', limited: false }, names)).toBe('720p');
    // A choice above the file plays the original: it says the choice.
    expect(qualityText('1080p', { choice: '1080p', applied: 'original', limited: false }, names)).toBe('1080p');
    // Before the answer for the new choice is there.
    expect(qualityText('720p', { choice: 'auto', applied: 'original', limited: false }, names)).toBe('720p');
    expect(qualityText('auto', null, names)).toBe('Automatic');
  });
});
