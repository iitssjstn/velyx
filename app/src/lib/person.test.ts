import { describe, expect, it } from 'vitest';
import { knownFor, personFacts, personHref, personTitleHref, socialLinks } from './person';
import { translator } from './i18n';

const t = translator('nl');
const date = (d: string) => d;

describe('person page', () => {
  it('opens a cast member only with a TMDB id', () => {
    expect(personHref(10297)).toBe('/person/10297');
    expect(personHref(null)).toBeNull();
    expect(personHref(undefined)).toBeNull();
  });

  it('opens a title here, its request page with Seerr, or nothing', () => {
    const base = { tmdbId: 9, title: 'x', year: null, posterPath: null, role: null };
    expect(personTitleHref({ ...base, type: 'movie', id: 3 }, false)).toBe('/movie/3');
    expect(personTitleHref({ ...base, type: 'show', id: 4 }, false)).toBe('/show/4');
    expect(personTitleHref({ ...base, type: 'show', id: null }, true)).toBe('/request/tv/9');
    expect(personTitleHref({ ...base, type: 'movie', id: null }, false)).toBeNull();
  });

  it('lists only https accounts, in a fixed order', () => {
    expect(socialLinks({ instagram: 'https://www.instagram.com/a', x: null, tiktok: 'javascript:x', facebook: null, youtube: null, imdb: 'https://www.imdb.com/name/nm1' }).map((s) => s.name)).toEqual(['Instagram', 'IMDb']);
  });

  it('writes the facts in the viewer’s language', () => {
    expect(personFacts({ birthday: '1969-11-04', deathday: null, age: 57, placeOfBirth: 'Uvalde' }, t, date)).toEqual([
      { label: 'Geboren', value: '1969-11-04 (57 jaar)' },
      { label: 'Geboren in', value: 'Uvalde' },
    ]);
    expect(personFacts({ birthday: '1946-03-14', deathday: '2008-01-22', age: 61, placeOfBirth: null }, t, date)[1]).toEqual({ label: 'Overleden', value: '2008-01-22 (61 jaar geworden)' });
    expect(knownFor('Acting', t)).toBe('Acteren');
    expect(knownFor('Lighting', t)).toBe('Lighting');
    expect(knownFor(null, t)).toBeNull();
  });
});
