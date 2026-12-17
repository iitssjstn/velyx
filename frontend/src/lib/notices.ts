/** A message for a viewer about a title they asked for: it is here now, or it was declined. */
export interface Notice {
  id: number;
  kind: 'requestAvailable' | 'requestDeclined';
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  reason: string | null;
  /** Of a show that is here now: which seasons came (null: a movie, or not known). */
  seasons?: number[] | null;
  local: { type: 'movie' | 'show'; id: number } | null;
  createdAt: number;
  read: boolean;
}

/** Where a message leads: the title's page here, else its request page. */
export function noticeHref(n: Pick<Notice, 'local' | 'mediaType' | 'tmdbId'>): string {
  if (n.local) return n.local.type === 'movie' ? `/movies/${n.local.id}` : `/shows/${n.local.id}`;
  return `/request/${n.mediaType}/${n.tmdbId}`;
}

/** Season numbers as text: "2", "2 and 3", "1, 2 and 3" (with the word for "and" of the language). */
export function seasonListText(seasons: number[], and: string): string {
  if (seasons.length < 2) return seasons.join('');
  return `${seasons.slice(0, -1).join(', ')} ${and} ${seasons[seasons.length - 1]}`;
}
