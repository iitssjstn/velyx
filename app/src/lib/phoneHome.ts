import type { Translate } from './i18n';
import { continueLine } from './continue';
import { resumeHref } from './resume';
import { heroPick } from './tvHome';
import type { Card, ContinueItem, HomeData } from './types';

/**
 * The new Home on a phone or tablet: a big card at the top (as on the website and the TV: where you
 * left off, else the newest title), buttons to the parts of the library, and a bar of four tabs.
 */

/** Tabs a phone shows: Movies, TV shows and Genres open from the buttons at the top of Home instead. */
const PHONE_ONLY_ELSEWHERE = new Set(['movies', 'shows', 'genres']);

/** Whether a tab shows in the bar: on a TV the bar at the top keeps them all, except My list (Account has it). Admin never (Account). */
export function tabShown(name: string, tv: boolean): boolean {
  // Admin opens from Account (administrators only), on a phone and a TV alike.
  if (name === 'admin') return false;
  if (tv) return name !== 'mylist';
  return !PHONE_ONLY_ELSEWHERE.has(name);
}

/** The buttons at the top of Home on a phone. */
export const HOME_CHIPS = [
  { key: 'shows', label: 'tabs.shows', href: '/shows' },
  { key: 'movies', label: 'tabs.movies', href: '/movies' },
  { key: 'genres', label: 'tabs.genres', href: '/genres' },
  { key: 'collections', label: 'account.collections', href: '/collections' },
] as const;

export type HomeChip = { key: string; label: (typeof HOME_CHIPS)[number]['label'] | 'music.title'; href: string };

/** The buttons, with Music after Genres once the server has music this viewer can hear. */
export function homeChips(music: boolean): HomeChip[] {
  if (!music) return [...HOME_CHIPS];
  const at = HOME_CHIPS.findIndex((c) => c.key === 'genres') + 1;
  return [...HOME_CHIPS.slice(0, at), { key: 'music', label: 'music.title', href: '/music' }, ...HOME_CHIPS.slice(at)];
}

/** The genre page opened on one genre of the library, from the Genres menu on Home. */
export function genreHref(kind: 'movies' | 'shows', genre: number): string {
  return `/genres?scope=library&kind=${kind}&genre=${genre}`;
}

/** A genre from the menu: only ids the server gave, a whole number above 0. */
export function genreParam(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export interface PhoneHero {
  /** "Pick up where you left off" or "New on your server". */
  kicker: string;
  title: string;
  /** Standing artwork for the card (poster first). */
  art: string | null;
  facts: string;
  /** 0–100, a line when picking up. */
  percent: number;
  play: string;
  details: string;
  /** What the watchlist button adds: the movie, or the show an episode belongs to. */
  saved: { kind: 'movie' | 'show'; id: number; active: boolean } | null;
}

function onList(list: Card[] | undefined, kind: 'movie' | 'show', id: number): boolean {
  return (list ?? []).some((c) => c.type === kind && c.id === id);
}

export function phoneHero(d: HomeData, t: Translate): PhoneHero | null {
  const pick = heroPick(d);
  if (!pick) return null;
  if (pick.kind === 'continue') {
    const cw: ContinueItem = pick.item;
    const target = cw.type === 'movie' ? { kind: 'movie' as const, id: cw.id } : cw.showId ? { kind: 'show' as const, id: cw.showId } : null;
    return {
      kicker: t('home.pickUp'),
      title: cw.title,
      art: cw.posterPath ?? cw.imagePath,
      facts: continueLine(cw, t),
      percent: Math.max(0, Math.min(100, cw.percent)),
      play: resumeHref(cw.type, cw.id),
      details: cw.type === 'movie' ? `/movie/${cw.id}` : cw.showId ? `/show/${cw.showId}` : resumeHref(cw.type, cw.id),
      saved: target ? { ...target, active: onList(d.watchlist, target.kind, target.id) } : null,
    };
  }
  const card = pick.card;
  const kind = card.type === 'movie' ? t('request.movie') : t('request.show');
  return {
    kicker: t('home.newHere'),
    title: card.title,
    art: card.posterPath ?? card.backdropPath,
    facts: [kind, ...(card.genres ?? []).slice(0, 2), card.year ? String(card.year) : null].filter(Boolean).join(' · '),
    percent: 0,
    // A movie plays from the start; a show opens its page (which season to start is chosen there).
    play: card.type === 'movie' ? `/play/movie/${card.id}` : `/show/${card.id}`,
    details: card.type === 'movie' ? `/movie/${card.id}` : `/show/${card.id}`,
    saved: { kind: card.type, id: card.id, active: onList(d.watchlist, card.type, card.id) },
  };
}

/** "34 min left" on a Continue Watching card; nothing when the length is not known. */
export function timeLeft(item: ContinueItem, t: Translate): string | null {
  const p = item.progress;
  if (!p || p.durationSec <= 0) return null;
  const min = Math.max(1, Math.round((p.durationSec - p.positionSec) / 60));
  return t('home.minutesLeft', { n: min });
}
