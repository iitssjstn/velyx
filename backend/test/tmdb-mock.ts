import type { FetchLike } from '../src/services/tmdb.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

export interface MockTmdb {
  fetch: FetchLike;
  calls: string[];
  offline: boolean;
  /** Breaking Bad's status and next episode, for a show that still runs. */
  show: { status: string; nextAirDate: string | null; nextSeason?: number; lastSeason?: number; seasonList?: number[] };
  /** Episodes (number and air date) per season, instead of three that aired in 2008. */
  seasons: Record<number, Array<{ n: number; air: string | null; still?: string | null }>>;
}

/** A tiny fake of the TMDB API covering the endpoints Vidalune uses. */
export function createMockTmdb(validKey = 'test-key'): MockTmdb {
  const state: MockTmdb = {
    calls: [],
    offline: false,
    show: { status: 'Ended', nextAirDate: null },
    seasons: {},
    fetch: async (input) => {
      const url = new URL(input);
      state.calls.push(url.pathname + url.search);
      if (state.offline) throw new Error('getaddrinfo ENOTFOUND api.themoviedb.org');
      if (url.hostname === 'image.tmdb.org') return new Response(PNG, { status: 200 });
      if (url.searchParams.get('api_key') !== validKey) return json({ status_message: 'Invalid API key' }, 401);
      const p = url.pathname.replace('/3', '');
      const q = (url.searchParams.get('query') ?? '').toLowerCase();
      if (p === '/configuration') return json({ images: {} });
      if (p === '/search/movie') {
        const all = [
          { id: 157336, title: 'Interstellar', original_title: 'Interstellar', release_date: '2014-11-05', popularity: 90, poster_path: '/inter.jpg' },
          { id: 301, title: 'Interstellar Wars', original_title: 'Interstellar Wars', release_date: '2016-01-01', popularity: 2, poster_path: null },
          { id: 603, title: 'The Matrix', original_title: 'The Matrix', release_date: '1999-03-30', popularity: 80, poster_path: '/matrix.jpg' },
          { id: 604, title: 'The Matrix Reloaded', original_title: 'The Matrix Reloaded', release_date: '2003-05-15', popularity: 50, poster_path: null },
        ];
        return json({ results: all.filter((r) => r.title.toLowerCase().includes(q)) });
      }
      if (p === '/search/tv') {
        const all = [{ id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad', first_air_date: '2008-01-20', popularity: 99, poster_path: '/bb.jpg' }];
        return json({ results: all.filter((r) => r.name.toLowerCase().includes(q)) });
      }
      // Translations (the interface languages): Dutch for Interstellar and Breaking Bad.
      const dutch: Record<string, { title?: string; name?: string; overview: string; tagline?: string }> = {
        'movie/157336': { title: 'Interstellar', overview: 'Een groep ontdekkingsreizigers reist door een wormgat.', tagline: 'De mensheid werd op aarde geboren.' },
        'tv/1396': { name: 'Breaking Bad', overview: 'Een scheikundeleraar begint een drugsimperium.' },
      };
      const translations = (key: string) => ({ translations: dutch[key] ? [{ iso_639_1: 'de', iso_3166_1: 'DE', data: { overview: 'Deutsch' } }, { iso_639_1: 'nl', iso_3166_1: 'BE', data: { overview: 'Vlaams' } }, { iso_639_1: 'nl', iso_3166_1: 'NL', data: dutch[key] }] : [] });
      // Age ratings: Interstellar 12 in the Netherlands, The Matrix only rated in the US, Breaking Bad TV-MA.
      if (p === '/movie/157336/release_dates') return json({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG-13', type: 3 }] }, { iso_3166_1: 'NL', release_dates: [{ certification: '', type: 1 }, { certification: '12', type: 3 }] }] });
      if (p === '/movie/603/release_dates') return json({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R', type: 3 }] }] });
      if (p === '/tv/1396/content_ratings') return json({ results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] });
      if (/^\/(movie\/\d+\/release_dates|tv\/\d+\/content_ratings)$/.test(p)) return json({ results: [] });
      const onlyTranslations = /^\/(movie|tv)\/(\d+)\/translations$/.exec(p);
      if (onlyTranslations) return json(translations(`${onlyTranslations[1]}/${onlyTranslations[2]}`));
      const withTranslations = (url.searchParams.get('append_to_response') ?? '').includes('translations');
      if (/^\/person\/10297$/.test(p)) {
        const nl = url.searchParams.get('language')?.startsWith('nl');
        return json({
          id: 10297,
          name: 'Matthew McConaughey',
          biography: nl ? '' : 'American actor.',
          birthday: '1969-11-04',
          deathday: null,
          place_of_birth: 'Uvalde, Texas, USA',
          profile_path: '/mm.jpg',
          known_for_department: 'Acting',
          external_ids: { imdb_id: 'nm0000190', instagram_id: 'officiallymcconaughey', twitter_id: 'McConaughey', tiktok_id: null, facebook_id: 'javascript:alert(1)', youtube_id: null },
          combined_credits: {
            cast: [
              { id: 157336, media_type: 'movie', title: 'Interstellar', release_date: '2014-11-05', poster_path: '/i.jpg', character: 'Cooper', popularity: 50 },
              { id: 1396, media_type: 'tv', name: 'Breaking Bad', first_air_date: '2008-01-20', poster_path: '/bb.jpg', character: 'Himself', popularity: 40 },
              { id: 46648, media_type: 'tv', name: 'True Detective', first_air_date: '2014-01-12', poster_path: '/td.jpg', character: 'Rust Cohle', popularity: 60 },
              { id: 22, media_type: 'tv', name: 'Late Show', first_air_date: '2015-09-08', poster_path: null, character: 'Self', genre_ids: [10767] },
              { id: 16869, media_type: 'movie', title: 'Dallas Buyers Club', release_date: '2013-11-01', poster_path: '/dbc.jpg', character: 'Ron', popularity: 30 },
            ],
            crew: [{ id: 16869, media_type: 'movie', title: 'Dallas Buyers Club', release_date: '2013-11-01', poster_path: '/dbc.jpg', job: 'Producer' }],
          },
        });
      }
      if (/^\/person\/\d+$/.test(p)) return json({ status_message: 'not found' }, 404);
      const movie = /^\/movie\/(\d+)$/.exec(p);
      if (movie) {
        const id = Number(movie[1]);
        const matrix = { id: 2344, name: 'The Matrix Collection', poster_path: '/matrix-coll.jpg', backdrop_path: '/matrix-coll-back.jpg' };
        const base: Record<number, { title: string; date: string; genres: string[]; collection?: typeof matrix }> = {
          157336: { title: 'Interstellar', date: '2014-11-05', genres: ['Adventure', 'Drama', 'Science Fiction'] },
          603: { title: 'The Matrix', date: '1999-03-30', genres: ['Action', 'Science Fiction'], collection: matrix },
          604: { title: 'The Matrix Reloaded', date: '2003-05-15', genres: ['Action'], collection: matrix },
        };
        const m = base[id];
        if (!m) return json({ status_message: 'not found' }, 404);
        return json({
          id,
          title: m.title,
          original_title: m.title,
          overview: `${m.title} overview`,
          tagline: 'Tagline',
          runtime: 169,
          release_date: m.date,
          vote_average: 8.4,
          vote_count: 30000,
          poster_path: `/${id}-poster.jpg`,
          backdrop_path: `/${id}-backdrop.jpg`,
          imdb_id: `tt${id}`,
          genres: m.genres.map((name, i) => ({ id: i + 1, name })),
          belongs_to_collection: m.collection ?? null,
          ...(withTranslations ? { translations: translations(`movie/${id}`) } : {}),
          credits: {
            cast: [
              { id: 10297, name: 'Matthew McConaughey', character: 'Cooper', profile_path: '/mm.jpg', order: 0 },
              { id: 1813, name: 'Anne Hathaway', character: 'Brand', profile_path: null, order: 1 },
            ],
            crew: [{ id: 525, name: 'Christopher Nolan', job: 'Director', profile_path: null }],
          },
        });
      }
      if (p === '/tv/1396')
        return json({
          id: 1396,
          name: 'Breaking Bad',
          original_name: 'Breaking Bad',
          overview: 'A chemistry teacher...',
          first_air_date: '2008-01-20',
          status: state.show.status,
          next_episode_to_air: state.show.nextAirDate ? { air_date: state.show.nextAirDate, season_number: state.show.nextSeason ?? 6, episode_number: 1 } : null,
          ...(state.show.seasonList ? { seasons: state.show.seasonList.map((n) => ({ season_number: n })) } : {}),
          last_episode_to_air: state.show.lastSeason ? { air_date: '2008-01-20', season_number: state.show.lastSeason, episode_number: 1 } : null,
          vote_average: 8.9,
          poster_path: '/bb.jpg',
          backdrop_path: '/bb-back.jpg',
          genres: [{ id: 18, name: 'Drama' }],
          networks: [{ name: 'AMC' }],
          episode_run_time: [47],
          credits: { cast: [{ id: 17419, name: 'Bryan Cranston', character: 'Walter White', profile_path: null, order: 0 }], crew: [] },
          external_ids: { imdb_id: 'tt0903747', tvdb_id: 81189 },
          ...(withTranslations ? { translations: translations('tv/1396') } : {}),
        });
      const season = /^\/tv\/1396\/season\/(\d+)$/.exec(p);
      if (season) {
        const n = Number(season[1]);
        // In Dutch: TMDB's placeholder for an untranslated name ("Aflevering 1"), real names for the others.
        if (url.searchParams.get('language')?.startsWith('nl'))
          return json({
            season_number: n,
            name: `Seizoen ${n}`,
            overview: `Seizoen ${n} beschrijving`,
            episodes: (state.seasons[n]?.map((x) => x.n) ?? [1, 2, 3]).map((e) => ({ episode_number: e, season_number: n, name: e === 1 ? 'Aflevering 1' : `Nederlandse titel ${n}x${e}`, overview: e === 3 ? '' : 'Nederlandse afleveringsbeschrijving' })),
          });
        return json({
          season_number: n,
          name: `Season ${n}`,
          overview: `Season ${n} overview`,
          air_date: '2008-01-20',
          poster_path: `/bb-s${n}.jpg`,
          episodes: (state.seasons[n] ?? [1, 2, 3].map((e) => ({ n: e, air: '2008-01-20' }))).map((e) => ({
            episode_number: e.n,
            season_number: n,
            name: `Episode title ${n}x${e.n}`,
            overview: 'Episode overview',
            air_date: e.air,
            runtime: 58,
            vote_average: 8,
            still_path: e.still === undefined ? `/still-${n}-${e.n}.jpg` : e.still,
          })),
        });
      }
      return json({ status_message: 'not found' }, 404);
    },
  };
  return state;
}
