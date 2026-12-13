import { describe, expect, it } from 'vitest';
import { missingRow, nextEpisodeLine, seasonLine, seasonsHere } from './episodeList';

const now = new Date(2026, 11, 13);

describe('nextEpisodeLine', () => {
  it('names the episode and when it airs', () => {
    expect(nextEpisodeLine({ seasonNumber: 2, episodeNumber: 7, title: 'Coming 7', airDate: '2026-12-17' }, 'nl', now)).toEqual({ lead: 'Volgende aflevering', episode: 'S02E07 · Coming 7', when: 'do 17 dec · over 4 dagen' });
  });
  it('is nothing without a next episode', () => {
    expect(nextEpisodeLine(null, 'en', now)).toBeNull();
    expect(nextEpisodeLine(undefined, 'en', now)).toBeNull();
  });
  it('leaves out an unknown title and date', () => {
    expect(nextEpisodeLine({ seasonNumber: 1, episodeNumber: 3, title: null, airDate: null }, 'en', now)).toEqual({ lead: 'Next episode', episode: 'S01E03', when: '' });
  });
});

describe('missingRow', () => {
  const ep = { seasonNumber: 2, episodeNumber: 9, title: null, overview: null, airDate: '2026-12-10', runtime: null, stillPath: null };
  it('shows its date, how long ago it aired and that it is not here', () => {
    const row = missingRow(ep, undefined, 'nl', now);
    expect(row.title).toBe('S02E09');
    expect(missingRow({ ...ep, title: 'Later' }, undefined, 'nl', now).title).toBe('S02E09 · Later');
    expect(row.overview).toBe('Nog geen beschrijving.');
    expect(row.pills).toEqual([{ text: 'do 10 dec', tone: 'date' }, { text: '3 dagen geleden uitgezonden', tone: 'aired' }]);
    expect(row.state).toEqual({ text: 'Nog niet binnen', tone: 'aired' });
  });
  it('says where Sonarr is with it', () => {
    expect(missingRow(ep, { episodeNumber: 9, state: 'fetching', download: { fraction: 0.4, status: 'downloading' } }, 'en', now).state).toEqual({ text: 'Fetching 40%', tone: 'fetching' });
    expect(missingRow(ep, { episodeNumber: 9, state: 'unmonitored' }, 'en', now).state).toEqual({ text: 'Not followed by Sonarr', tone: 'muted' });
  });
  it('has no state before it airs', () => {
    const row = missingRow({ ...ep, airDate: '2026-12-20' }, { episodeNumber: 9, state: 'wanted' }, 'en', now);
    expect(row.state).toBeNull();
    expect(row.pills[1]).toEqual({ text: 'In 7 days', tone: 'soon' });
  });
});

describe('seasonLine', () => {
  it('counts what is here when episodes are missing', () => {
    expect(seasonLine({ id: 2, seasonNumber: 2, name: 'Season 2', episodeCount: 8, watchedCount: 0, missingCount: 3, totalCount: 11 }, 'en', '8 episodes', now)).toEqual({ text: '11 episodes · 8 on the server', badge: { text: 'Partly available', tone: 'partial' } });
  });
  it('keeps the plain count when all are here', () => {
    expect(seasonLine({ id: 1, seasonNumber: 1, name: 'Season 1', episodeCount: 8, watchedCount: 0 }, 'en', '8 episodes', now)).toEqual({ text: '8 episodes', badge: null });
  });
});

describe('seasonsHere', () => {
  it('leaves out announced seasons', () => {
    expect(seasonsHere([{ id: 1 }, { id: null }, { id: 3 }])).toEqual([{ id: 1 }, { id: 3 }]);
  });
});
