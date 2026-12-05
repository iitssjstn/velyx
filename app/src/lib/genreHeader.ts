/**
 * The filters above a genre's titles on a TV (title, explanation, source, films/series, "All genres").
 * They fold into one line once a title has the focus, so more rows fit on the screen, and unfold when
 * the focus goes back up to them. Only with a genre chosen and only on a TV; phones scroll them away.
 */
export type GenreHeaderEvent = 'title' | 'filters';

export function genreHeaderFolded(folded: boolean, event: GenreHeaderEvent, tv: boolean, genreChosen: boolean): boolean {
  if (!tv || !genreChosen) return false;
  return event === 'title';
}

/** The single line the folded filters show, e.g. "Action · Your library · Movies". */
export function genreHeaderLine(parts: (string | undefined)[]): string {
  return parts.filter((part): part is string => Boolean(part)).join(' · ');
}
