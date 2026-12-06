/**
 * What a card already shows of a title (name, poster, backdrop): kept so the title's own page can
 * show it at once while the rest loads. Only in memory, a few hundred titles at most.
 */
export interface Preview {
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
}

/** A movie or show here, or a catalog title on its request screen. */
export type PreviewKind = 'movie' | 'show' | 'request-movie' | 'request-tv';

export interface PreviewOf {
  kind: PreviewKind;
  id: number;
  preview: Preview;
}

/** What a Continue watching card leads to (a movie, or the show of an episode), with what it shows. */
export function continuePreview(item: { type: 'movie' | 'episode'; id: number; showId: number | null; title: string; posterPath: string | null; imagePath: string | null }): PreviewOf | null {
  if (item.type === 'movie') return { kind: 'movie', id: item.id, preview: { title: item.title, posterPath: item.posterPath, backdropPath: item.imagePath } };
  // The still of an episode is not the show's backdrop: the screen keeps its own.
  return item.showId ? { kind: 'show', id: item.showId, preview: { title: item.title, posterPath: item.posterPath, backdropPath: null } } : null;
}

/** What a catalog card leads to: the title here, or its request screen. */
export function catalogPreview(item: { mediaType: 'movie' | 'tv'; tmdbId: number; title: string; posterPath: string | null; local: { type: 'movie' | 'show'; id: number } | null }): PreviewOf {
  const preview = { title: item.title, posterPath: item.posterPath, backdropPath: null };
  return item.local ? { kind: item.local.type, id: item.local.id, preview } : { kind: `request-${item.mediaType}`, id: item.tmdbId, preview };
}

/** Keeps one of the above for its screen. */
export function rememberFor(of: PreviewOf | null): void {
  if (of) rememberPreview(of.kind, of.id, of.preview);
}

const MAX = 400;
const known = new Map<string, Preview>();

export function rememberPreview(kind: PreviewKind, id: number | string, preview: Preview): void {
  const key = `${kind}:${id}`;
  // The newest stay: a title seen again moves to the end.
  known.delete(key);
  known.set(key, { title: preview.title, posterPath: preview.posterPath ?? null, backdropPath: preview.backdropPath ?? null });
  if (known.size > MAX) known.delete(known.keys().next().value!);
}

export function previewOf(kind: PreviewKind, id: number | string): Preview | null {
  return known.get(`${kind}:${id}`) ?? null;
}

/** For tests. */
export function forgetPreviews(): void {
  known.clear();
}

/** How long after a failed poster it is asked again (once). */
export const ARTWORK_RETRY_MS = 1500;
