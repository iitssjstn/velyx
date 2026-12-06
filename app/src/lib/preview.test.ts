import { beforeEach, describe, expect, it } from 'vitest';
import { catalogPreview, continuePreview, forgetPreviews, previewOf, rememberFor, rememberPreview } from './preview';

beforeEach(() => forgetPreviews());

describe('what a card already shows of a title', () => {
  it('is kept per kind and id', () => {
    rememberPreview('movie', 7, { title: 'Interstellar', posterPath: '/p.jpg', backdropPath: null });
    expect(previewOf('movie', 7)).toEqual({ title: 'Interstellar', posterPath: '/p.jpg', backdropPath: null });
    expect(previewOf('show', 7)).toBeNull();
    expect(previewOf('movie', 8)).toBeNull();
  });

  it('keeps only the newest few hundred', () => {
    for (let id = 1; id <= 450; id++) rememberPreview('movie', id, { title: `Film ${id}`, posterPath: null, backdropPath: null });
    expect(previewOf('movie', 1)).toBeNull();
    expect(previewOf('movie', 450)?.title).toBe('Film 450');
  });
});

describe('opening from Continue watching and the catalog', () => {
  const cw = { title: 'Reacher', posterPath: '/r.jpg', imagePath: '/still.jpg' };

  it('keeps a movie with its own picture, and the show of an episode without the still', () => {
    rememberFor(continuePreview({ ...cw, type: 'movie', id: 3, showId: null }));
    expect(previewOf('movie', 3)).toEqual({ title: 'Reacher', posterPath: '/r.jpg', backdropPath: '/still.jpg' });
    rememberFor(continuePreview({ ...cw, type: 'episode', id: 42, showId: 9 }));
    expect(previewOf('show', 9)).toEqual({ title: 'Reacher', posterPath: '/r.jpg', backdropPath: null });
    expect(continuePreview({ ...cw, type: 'episode', id: 43, showId: null })).toBeNull();
  });

  it('keeps a catalog title for its request screen, or for its own screen when it is here', () => {
    const item = { mediaType: 'tv' as const, tmdbId: 1399, title: 'Dune: Prophecy', posterPath: '/d.jpg', local: null };
    rememberFor(catalogPreview(item));
    expect(previewOf('request-tv', 1399)?.title).toBe('Dune: Prophecy');
    rememberFor(catalogPreview({ ...item, local: { type: 'show', id: 5 } }));
    expect(previewOf('show', 5)?.posterPath).toBe('/d.jpg');
  });
});
