import { useCallback, useContext, useEffect, useRef } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { api } from './api';
import { rememberPreview, type Preview, type PreviewKind } from './preview';

/** How long the pointer rests on a card before its page is fetched (passing over it does nothing). */
export const HOVER_MS = 200;

/**
 * For a card that opens a movie or show: its page is fetched ahead, when the pointer rests on the
 * card and at once when it is pressed or gets keyboard focus, so the page is there when it opens.
 * What the card shows is kept for the page to show meanwhile. Same query as the page itself.
 */
export function useTitlePrefetch(kind: 'movie' | 'show', id: number, preview: Preview) {
  return usePrefetch(kind, id, preview, `/api/${kind}s/${id}`, [kind, id]);
}

/**
 * Where a catalog card leads: the title's own page when it is here, otherwise its request page.
 * Both are fetched ahead the same way, and show what the card showed while they load.
 */
export function useCatalogPrefetch(item: { mediaType: 'movie' | 'tv'; tmdbId: number; title: string; posterPath: string | null; local: { type: 'movie' | 'show'; id: number } | null }) {
  const preview = { title: item.title, posterPath: item.posterPath, backdropPath: null };
  const { local } = item;
  const kind: PreviewKind = local ? local.type : `request-${item.mediaType}`;
  const id = local ? local.id : item.tmdbId;
  const url = local ? `/api/${local.type}s/${local.id}` : `/api/seerr/${item.mediaType}/${item.tmdbId}`;
  const queryKey = local ? [local.type, local.id] : ['seerr', 'details', item.mediaType, item.tmdbId];
  return usePrefetch(kind, id, preview, url, queryKey);
}

function usePrefetch(kind: PreviewKind, id: number, preview: Preview, url: string, queryKey: readonly unknown[]) {
  // A card can stand somewhere without loaded data around it: then it only keeps what it shows.
  const qc = useContext(QueryClientContext);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { title, posterPath, backdropPath } = preview;
  const key = JSON.stringify(queryKey);
  const now = useCallback(() => {
    clearTimeout(timer.current);
    rememberPreview(kind, id, { title, posterPath, backdropPath });
    void qc?.prefetchQuery({ queryKey: JSON.parse(key) as unknown[], queryFn: () => api.get(url) });
  }, [qc, kind, id, title, posterPath, backdropPath, url, key]);
  const soon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(now, HOVER_MS);
  }, [now]);
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  useEffect(() => cancel, [cancel]);
  return { onPointerEnter: soon, onPointerLeave: cancel, onPointerDown: now, onFocus: now };
}
