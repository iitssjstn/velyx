import { describe, expect, it } from 'vitest';
import { NEW_FOR_MS, newLabel } from './newLabel';

const now = Date.UTC(2026, 11, 5);
const day = 24 * 60 * 60_000;
const show = { type: 'show' as const, episodeCount: 10, watchedCount: 0 };

describe('newLabel', () => {
  it('marks a film added this week, until it is watched', () => {
    expect(newLabel({ type: 'movie', addedAt: now - day, progress: null }, now)).toBe('new');
    expect(newLabel({ type: 'movie', addedAt: now - day, progress: { completed: true } }, now)).toBeNull();
    expect(newLabel({ type: 'movie', addedAt: now - NEW_FOR_MS - 1, progress: null }, now)).toBeNull();
  });
  it('tells a new series from a new episode of an older one', () => {
    expect(newLabel({ ...show, showAddedAt: now - 2 * day, addedAt: now - day }, now)).toBe('new');
    expect(newLabel({ ...show, showAddedAt: now - 60 * day, addedAt: now - day }, now)).toBe('newEpisode');
    expect(newLabel({ ...show, showAddedAt: now - 60 * day, addedAt: now - 30 * day }, now)).toBeNull();
  });
  it('drops it once every episode is watched, and says nothing for older servers', () => {
    expect(newLabel({ ...show, watchedCount: 10, showAddedAt: now - day, addedAt: now - day }, now)).toBeNull();
    expect(newLabel({ ...show, addedAt: now - day }, now)).toBeNull();
  });
});
