/** What an administrator deletes from a title's page: the movie, the whole show, or one season. */
export type DeleteChoice = 'all' | number;
/** Within a chosen season: the whole season, or one episode (its id). */
export type EpisodeChoice = 'season' | number;

export interface DeleteResult {
  deleted: number;
  failed: { path: string | null; error: string | null }[];
  via: 'radarr' | 'sonarr' | null;
  /** Its request in Seerr: removed, or Seerr could not be reached. */
  request: 'cleared' | 'failed' | null;
}

/** The request body for `POST /api/admin/titles/delete`. */
export function deleteBody(
  type: 'movie' | 'show',
  id: number,
  choice: DeleteChoice,
  episode: EpisodeChoice = 'season',
): { type: 'movie' | 'show'; id: number; season?: number; episode?: number; confirm: true } {
  if (type !== 'show' || choice === 'all') return { type, id, confirm: true };
  return episode === 'season' ? { type, id, season: choice, confirm: true } : { type, id, episode, confirm: true };
}

/** Whether the page is gone afterwards (the title itself was deleted, not one season). */
export function leavesPage(choice: DeleteChoice): boolean {
  return choice === 'all';
}

/** The first failure, with the file's name, so it is clear which file it is about. */
export function failureText(f: { path: string | null; error: string | null }): string {
  const name = f.path?.split(/[\\/]/).filter(Boolean).pop();
  return name ? `${name}: ${f.error ?? ''}` : (f.error ?? '');
}
