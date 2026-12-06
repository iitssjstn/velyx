/**
 * What a card already shows of a title (name, poster, backdrop): kept so the title's own page can
 * show it at once while the rest loads. Only in memory, a few hundred titles at most.
 */
export interface Preview {
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
}

/** A movie or show here, or a catalog title on its request page. */
export type PreviewKind = 'movie' | 'show' | 'request-movie' | 'request-tv';

const MAX = 400;
const known = new Map<string, Preview>();

export function rememberPreview(kind: PreviewKind, id: number, preview: Preview): void {
  const key = `${kind}:${id}`;
  // The newest stay: a title seen again moves to the end.
  known.delete(key);
  known.set(key, { title: preview.title, posterPath: preview.posterPath ?? null, backdropPath: preview.backdropPath ?? null });
  if (known.size > MAX) known.delete(known.keys().next().value!);
}

export function previewOf(kind: PreviewKind, id: number): Preview | null {
  return known.get(`${kind}:${id}`) ?? null;
}

/** For tests. */
export function forgetPreviews(): void {
  known.clear();
}
