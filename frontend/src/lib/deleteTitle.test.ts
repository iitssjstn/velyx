import { describe, expect, it } from 'vitest';
import { deleteBody, leavesPage } from './deleteTitle';

describe('deleteBody', () => {
  it('deletes a movie or a whole show', () => {
    expect(deleteBody('movie', 3, 'all')).toEqual({ type: 'movie', id: 3, confirm: true });
    expect(deleteBody('show', 4, 'all')).toEqual({ type: 'show', id: 4, confirm: true });
  });
  it('deletes one season of a show', () => {
    expect(deleteBody('show', 4, 2)).toEqual({ type: 'show', id: 4, season: 2, confirm: true });
    expect(deleteBody('show', 4, 0)).toEqual({ type: 'show', id: 4, season: 0, confirm: true });
  });
  it('deletes one episode of a show', () => {
    expect(deleteBody('show', 4, 2, 31)).toEqual({ type: 'show', id: 4, episode: 31, confirm: true });
    expect(deleteBody('show', 4, 2, 'season')).toEqual({ type: 'show', id: 4, season: 2, confirm: true });
    expect(deleteBody('show', 4, 'all', 31)).toEqual({ type: 'show', id: 4, confirm: true });
  });
  it('leaves the page only when the whole title went', () => {
    expect(leavesPage('all')).toBe(true);
    expect(leavesPage(1)).toBe(false);
  });
});
