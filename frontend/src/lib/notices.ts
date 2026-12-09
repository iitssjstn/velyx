/** A message for a viewer about a title they asked for: it is here now, or it was declined. */
export interface Notice {
  id: number;
  kind: 'requestAvailable' | 'requestDeclined';
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  reason: string | null;
  local: { type: 'movie' | 'show'; id: number } | null;
  createdAt: number;
  read: boolean;
}

/** Where a message leads: the title's page here, else its request page. */
export function noticeHref(n: Pick<Notice, 'local' | 'mediaType' | 'tmdbId'>): string {
  if (n.local) return n.local.type === 'movie' ? `/movies/${n.local.id}` : `/shows/${n.local.id}`;
  return `/request/${n.mediaType}/${n.tmdbId}`;
}
