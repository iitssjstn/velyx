import { describe, expect, it } from 'vitest';
import { episodeTarget } from './episodeOpen';
import { resumeHref } from './resume';

describe('episodeTarget', () => {
  it('does not play an episode whose file cannot be read', () => {
    expect(episodeTarget({ id: 4, unreadable: true, progress: null })).toBeNull();
  });
  it('starts a watched episode over and resumes the rest', () => {
    expect(episodeTarget({ id: 4, progress: { completed: true } })).toBe('/play/episode/4?t=0');
    expect(episodeTarget({ id: 4, progress: null })).toBe(resumeHref('episode', 4));
  });
});
