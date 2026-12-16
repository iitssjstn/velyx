import { describe, expect, it } from 'vitest';
import { translator } from './i18n';
import {
  arrLinkPath,
  arrLinkRow,
  candidateLine,
  collectionRequest,
  deleteChoices,
  deleteNotice,
  deleteRequest,
  episodeChoices,
  managesTitles,
  manualIds,
  matchRequest,
  matchSearchPath,
  matchedRoute,
  refreshNotice,
  refreshPath,
  yearInput,
} from './adminItem';

describe('admin actions on a title', () => {
  it('are for administrators only', () => {
    expect(managesTitles({ role: 'admin' })).toBe(true);
    expect(managesTitles({ role: 'user' })).toBe(false);
    expect(managesTitles(null)).toBe(false);
  });

  it('search TMDB with the title and a valid year only', () => {
    expect(matchSearchPath('movie', '  The  Matrix ', '1999')).toBe('/api/admin/match/search?type=movie&query=The+Matrix&year=1999');
    expect(matchSearchPath('show', 'Lupin', '')).toBe('/api/admin/match/search?type=show&query=Lupin');
    expect(matchSearchPath('show', 'Lupin', '199')).toBe('/api/admin/match/search?type=show&query=Lupin');
    expect(matchSearchPath('show', 'Lupin', '3000')).toBe('/api/admin/match/search?type=show&query=Lupin');
    expect(matchSearchPath('movie', '   ', '1999')).toBeNull();
    expect(yearInput('19a99x2')).toBe('1999');
  });

  it('send the chosen entry and refresh to the admin API', () => {
    expect(matchRequest('show', 4, 99)).toEqual({ path: '/api/admin/match', body: { type: 'show', id: 4, tmdbId: 99 } });
    expect(refreshPath('movie', 7)).toBe('/api/admin/refresh/movie/7');
    expect(refreshNotice('matched')).toBe('adminItem.refreshed');
    expect(refreshNotice('unmatched')).toBe('adminItem.noMatch');
  });

  it('open the merged movie when it got another id', () => {
    expect(matchedRoute('movie', 3, 3)).toBeNull();
    expect(matchedRoute('movie', 3, 8)).toBe('/movie/8');
    expect(matchedRoute('show', 3, 9)).toBe('/show/9');
  });

  it('put a title in a collection or take it out', () => {
    expect(manualIds([{ id: 1, name: 'Saga', kind: 'auto' }, { id: 2, name: 'Mine', kind: 'manual' }])).toEqual([2]);
    expect(manualIds(undefined)).toEqual([]);
    expect(collectionRequest('movie', 5, 2, true)).toEqual({ method: 'POST', path: '/api/collections/2/items', body: { movieId: 5 } });
    expect(collectionRequest('show', 5, 2, true)).toEqual({ method: 'POST', path: '/api/collections/2/items', body: { showId: 5 } });
    expect(collectionRequest('show', 5, 2, false)).toEqual({ method: 'DELETE', path: '/api/collections/2/items/show/5' });
  });

  it('describe a candidate', () => {
    expect(candidateLine({ title: 'Lupin', originalTitle: 'Lupin', year: 2021, confidence: 0.934 })).toBe('2021 · 93%');
    expect(candidateLine({ title: 'Money Heist', originalTitle: 'La casa de papel', year: null, confidence: 1.2 })).toBe('La casa de papel · 100%');
  });
});

describe('deleting a title', () => {
  const nl = translator('nl');
  it('asks for a movie, a whole show or one season', () => {
    expect(deleteRequest('movie', 3, 'all')).toEqual({ path: '/api/admin/titles/delete', body: { type: 'movie', id: 3, confirm: true } });
    expect(deleteRequest('show', 4, 'all').body).toEqual({ type: 'show', id: 4, confirm: true });
    expect(deleteRequest('show', 4, 2).body).toEqual({ type: 'show', id: 4, season: 2, confirm: true });
    expect(deleteRequest('show', 4, 2, 31).body).toEqual({ type: 'show', id: 4, episode: 31, confirm: true });
    expect(deleteRequest('show', 4, 'all', 31).body).toEqual({ type: 'show', id: 4, confirm: true });
  });
  it('offers the whole season, then each episode that is here', () => {
    expect(episodeChoices([], nl)).toEqual([]);
    expect(
      episodeChoices(
        [
          { id: 31, seasonNumber: 2, episodeNumber: 1, title: 'Pilot', fileId: 70 },
          { id: 32, seasonNumber: 2, episodeNumber: 2, title: null, fileId: null },
          { id: 33, seasonNumber: 2, episodeNumber: 3, title: null, fileId: 71 },
        ],
        nl,
      ),
    ).toEqual([
      { value: 'season', label: 'Het hele seizoen' },
      { value: 31, label: 'S02E01 · Pilot' },
      { value: 33, label: 'S02E03' },
    ]);
  });
  it('offers the whole show first, then each season', () => {
    expect(deleteChoices('movie', [], nl)).toEqual([]);
    expect(deleteChoices('show', [{ seasonNumber: 1, name: 'Seizoen 1' }, { seasonNumber: 2, name: '' }], nl)).toEqual([
      { value: 'all', label: 'De hele serie' },
      { value: 1, label: 'Seizoen 1' },
      { value: 2, label: 'Seizoen 2' },
    ]);
  });
  it('says what happened', () => {
    expect(deleteNotice({ deleted: 1, failed: [], via: 'radarr', request: 'cleared' }, 'Heat', nl)).toBe('“Heat” verwijderd.');
    expect(deleteNotice({ deleted: 1, failed: [{ path: 'a.mkv', error: 'Alleen-lezen' }], via: null, request: null }, 'Heat', nl)).toBe('1 bestand(en) verwijderd; 1 konden niet verwijderd worden: a.mkv: Alleen-lezen');
    expect(deleteNotice({ deleted: 0, failed: [{ path: '/media/films/Heat (1995)/Heat.mkv', error: 'Kapot' }], via: null, request: null }, 'Heat', nl)).toContain('Heat.mkv: Kapot');
  });
});

describe('the page of a title in Sonarr or Radarr', () => {
  it('asks the server for the link of a show or movie', () => {
    expect(arrLinkPath('show', 5)).toBe('/api/admin/arr/link/show/5');
    expect(arrLinkPath('movie', 8)).toBe('/api/admin/arr/link/movie/8');
  });

  it('offers a row for a show in Sonarr and a movie in Radarr, never on a TV', () => {
    expect(arrLinkRow('show', { service: 'sonarr', url: 'http://nas:8989/series/reacher' }, false)).toEqual({ label: 'adminItem.openInSonarr', url: 'http://nas:8989/series/reacher' });
    expect(arrLinkRow('movie', { service: 'radarr', url: 'https://radarr.example.com/movie/heat-949' }, false)?.label).toBe('adminItem.openInRadarr');
    expect(arrLinkRow('show', { service: 'sonarr', url: 'http://nas:8989/series/reacher' }, true)).toBeNull();
  });

  it('offers nothing without a link, or for an address that is not a web page', () => {
    expect(arrLinkRow('show', undefined, false)).toBeNull();
    expect(arrLinkRow('show', { service: 'sonarr', url: null }, false)).toBeNull();
    expect(arrLinkRow('show', { service: 'sonarr', url: 'javascript:alert(1)' }, false)).toBeNull();
  });
});
