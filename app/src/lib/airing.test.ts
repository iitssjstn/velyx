import { describe, expect, it } from 'vitest';
import { airDay, airLabel, daysUntil, hasAired, missingLabel, seasonBadge } from './airing';

const now = new Date(2026, 11, 13, 15, 0);

describe('airing labels', () => {
  it('counts days from today', () => {
    expect(daysUntil('2026-12-13', now)).toBe(0);
    expect(daysUntil('2026-12-17', now)).toBe(4);
    expect(daysUntil('2026-12-10', now)).toBe(-3);
    expect(daysUntil('soon', now)).toBeNull();
    expect(daysUntil(null, now)).toBeNull();
  });

  it('names the day, with the year when it is not this year', () => {
    expect(airDay('2026-12-17', 'nl', now)).toBe('do 17 dec');
    expect(airDay('2026-12-17', 'en', now)).toBe('Thu 17 Dec');
    expect(airDay('2027-01-05', 'nl', now)).toBe('di 5 jan 2027');
  });

  it('says how far off it is, and nothing a week after it aired', () => {
    expect(airLabel('2026-12-17', 'nl', now)).toEqual({ text: 'Over 4 dagen', tone: 'soon' });
    expect(airLabel('2026-12-14', 'nl', now)).toEqual({ text: 'Morgen', tone: 'soon' });
    expect(airLabel('2026-12-13', 'nl', now)).toEqual({ text: 'Vandaag', tone: 'soon' });
    expect(airLabel('2026-12-12', 'nl', now)).toEqual({ text: 'Gisteren uitgezonden', tone: 'aired' });
    expect(airLabel('2026-12-10', 'nl', now)).toEqual({ text: '3 dagen geleden uitgezonden', tone: 'aired' });
    expect(airLabel('2026-12-01', 'nl', now)).toBeNull();
    expect(hasAired('2026-12-13', now)).toBe(false);
    expect(hasAired('2026-12-12', now)).toBe(true);
  });

  it('labels a season with episodes not here', () => {
    expect(seasonBadge({ episodeCount: 5, missingCount: 3, airDate: null }, 'nl', now)).toEqual({ text: 'Deels beschikbaar', tone: 'partial' });
    expect(seasonBadge({ episodeCount: 5, missingCount: 0, airDate: null }, 'nl', now)).toBeNull();
    expect(seasonBadge({ announced: true, episodeCount: 0, missingCount: 8, airDate: '2027-01-05' }, 'nl', now)).toEqual({ text: 'Vanaf 5 jan 2027', tone: 'soon' });
    expect(seasonBadge({ announced: true, episodeCount: 0, missingCount: 8, airDate: '2026-11-01' }, 'nl', now)).toEqual({ text: 'Nog niet binnen', tone: 'aired' });
  });

  it('says where fetching is, and only that before an episode airs', () => {
    const fetching = { episodeNumber: 6, state: 'fetching' as const, download: { fraction: 0.42, status: 'downloading' as const } };
    expect(missingLabel('2026-12-10', fetching, 'nl', now)).toEqual({ text: 'Wordt opgehaald 42%', tone: 'fetching' });
    expect(missingLabel('2026-12-10', { ...fetching, download: { fraction: 0, status: 'queued' } }, 'nl', now)?.text).toBe('Wacht op ophalen');
    expect(missingLabel('2026-12-10', { ...fetching, download: { fraction: 0.5, status: 'warning' } }, 'nl', now)?.text).toBe('Probleem bij ophalen');
    expect(missingLabel('2026-12-10', { episodeNumber: 6, state: 'wanted' }, 'nl', now)?.text).toBe('Sonarr zoekt');
    expect(missingLabel('2026-12-10', { episodeNumber: 6, state: 'unmonitored' }, 'nl', now)?.text).toBe('Niet gevolgd door Sonarr');
    expect(missingLabel('2026-12-10', undefined, 'nl', now)?.text).toBe('Nog niet binnen');
    expect(missingLabel('2026-12-20', { episodeNumber: 6, state: 'wanted' }, 'nl', now)).toBeNull();
    expect(missingLabel(null, undefined, 'nl', now)).toBeNull();
  });
});
