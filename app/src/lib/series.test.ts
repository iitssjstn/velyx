import { describe, expect, it } from 'vitest';
import { seriesAction } from './series';
import { translator } from './i18n';

const t = translator('nl');
const up = (progress: { positionSec: number; durationSec: number; completed: boolean } | null = null) => ({ id: 7, seasonNumber: 1, episodeNumber: 1, progress });

describe('seriesAction', () => {
  it('plays the first episode when nothing was watched, never "continue"', () => {
    expect(seriesAction({ upNext: up(), watchedCount: 0, episodeCount: 4 }, t)).toEqual({ label: 'S01E01 afspelen', href: '/play/episode/7?t=0', startOverHref: null });
  });
  it('resumes an episode in progress, with a way to start it over', () => {
    expect(seriesAction({ upNext: up({ positionSec: 600, durationSec: 3000, completed: false }), watchedCount: 0, episodeCount: 4 }, t)).toEqual({ label: 'S01E01 hervatten', href: '/play/episode/7?resume=1', startOverHref: '/play/episode/7?t=0' });
  });
  it('plays the next episode after some were watched', () => {
    expect(seriesAction({ upNext: { ...up(), episodeNumber: 3 }, watchedCount: 2, episodeCount: 4 }, t)?.label).toBe('Volgende afspelen: S01E03');
  });
  it('watches again when everything was watched', () => {
    expect(seriesAction({ upNext: up(), watchedCount: 4, episodeCount: 4 }, t)?.label).toBe('Opnieuw kijken vanaf S01E01');
  });
  it('has no button without an episode to play', () => {
    expect(seriesAction({ upNext: null, watchedCount: 0, episodeCount: 0 }, t)).toBeNull();
  });
});
