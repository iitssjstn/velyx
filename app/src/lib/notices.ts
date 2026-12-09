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

export interface NoticeList {
  items: Notice[];
  unread: number;
}

/** Where a message leads: the title's screen here, else its request screen. */
export function noticeTarget(n: Pick<Notice, 'local' | 'mediaType' | 'tmdbId'>): string {
  if (n.local) return n.local.type === 'movie' ? `/movie/${n.local.id}` : `/show/${n.local.id}`;
  return `/request/${n.mediaType}/${n.tmdbId}`;
}

/** The text keys of a message: what came of it, and why (a declined request, when said). */
export function noticeLines(n: Pick<Notice, 'kind' | 'title' | 'reason'>): { key: 'notices.available' | 'notices.declined'; why: string | null } {
  return { key: n.kind === 'requestAvailable' ? 'notices.available' : 'notices.declined', why: n.kind === 'requestDeclined' ? n.reason : null };
}
