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
export function noticeLines(n: Pick<Notice, 'kind' | 'title' | 'reason' | 'seasons'>): {
  key: 'notices.available' | 'notices.availableSeason' | 'notices.availableSeasons' | 'notices.declined';
  seasons: number[];
  why: string | null;
} {
  if (n.kind === 'requestDeclined') return { key: 'notices.declined', seasons: [], why: n.reason };
  const seasons = n.seasons ?? [];
  return { key: seasons.length === 0 ? 'notices.available' : seasons.length === 1 ? 'notices.availableSeason' : 'notices.availableSeasons', seasons, why: null };
}

/** Season numbers as text: "2", "2 and 3", "1, 2 and 3" (with the word for "and" of the language). */
export function seasonListText(seasons: number[], and: string): string {
  if (seasons.length < 2) return seasons.join('');
  return `${seasons.slice(0, -1).join(', ')} ${and} ${seasons[seasons.length - 1]}`;
}
