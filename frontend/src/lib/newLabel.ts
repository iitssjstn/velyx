/**
 * The label on a poster for something that came in this week: "New" for a film or series that is
 * new on the server, "New episode" for a series that was here already and got an episode. Gone
 * once it has been watched (a film), or once all episodes have been (a series). Same file in app/.
 */
export const NEW_FOR_MS = 7 * 24 * 60 * 60_000;

type Labelled =
  | { type: 'movie'; addedAt?: number; progress?: { completed: boolean } | null }
  | { type: 'show'; addedAt?: number; showAddedAt?: number; episodeCount: number; watchedCount: number };

export type NewLabel = 'new' | 'newEpisode' | null;

export function newLabel(card: Labelled, now: number = Date.now()): NewLabel {
  const recent = (at: number | undefined) => typeof at === 'number' && at > 0 && now - at < NEW_FOR_MS;
  if (card.type === 'movie') return recent(card.addedAt) && !card.progress?.completed ? 'new' : null;
  if (card.episodeCount > 0 && card.watchedCount >= card.episodeCount) return null;
  if (recent(card.showAddedAt)) return 'new';
  // Older servers do not say when the series itself came: no label rather than a wrong one.
  if (card.showAddedAt === undefined) return null;
  return recent(card.addedAt) ? 'newEpisode' : null;
}
