/**
 * Labels for episodes that are not on the server yet (and the season they are in): the day it airs
 * ("Wed 17 Dec"), how far off that is ("In 4 days", "Aired 3 days ago"), and where Sonarr is with it.
 * Same file in app/; own names instead of Intl, so phone, TV and website show exactly the same.
 */
type Lang = 'en' | 'nl';

const DAY = 86_400_000;

const T: Record<Lang, {
  days: string[];
  months: string[];
  today: string;
  tomorrow: string;
  inDays: (n: number) => string;
  yesterday: string;
  daysAgo: (n: number) => string;
  notHere: string;
  partial: string;
  from: (day: string) => string;
  fetching: (percent: number) => string;
  queued: string;
  problem: string;
  wanted: string;
  unmonitored: string;
  noPicture: string;
  noOverview: string;
  notYet: string;
  next: string;
  ofTotal: (here: number, total: number) => string;
}> = {
  en: {
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    today: 'Airs today',
    tomorrow: 'Tomorrow',
    inDays: (n) => `In ${n} days`,
    yesterday: 'Aired yesterday',
    daysAgo: (n) => `Aired ${n} days ago`,
    notHere: 'Not here yet',
    partial: 'Partly available',
    from: (day) => `From ${day}`,
    fetching: (p) => `Fetching ${p}%`,
    queued: 'Waiting to fetch',
    problem: 'Problem fetching',
    wanted: 'Sonarr is looking',
    unmonitored: 'Not followed by Sonarr',
    noPicture: 'No picture yet',
    noOverview: 'No description yet.',
    notYet: 'Not on the server yet',
    next: 'Next episode',
    ofTotal: (here, total) => `${total} episodes · ${here} on the server`,
  },
  nl: {
    days: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'],
    months: ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'],
    today: 'Vandaag',
    tomorrow: 'Morgen',
    inDays: (n) => `Over ${n} dagen`,
    yesterday: 'Gisteren uitgezonden',
    daysAgo: (n) => `${n} dagen geleden uitgezonden`,
    notHere: 'Nog niet binnen',
    partial: 'Deels beschikbaar',
    from: (day) => `Vanaf ${day}`,
    fetching: (p) => `Wordt opgehaald ${p}%`,
    queued: 'Wacht op ophalen',
    problem: 'Probleem bij ophalen',
    wanted: 'Sonarr zoekt',
    unmonitored: 'Niet gevolgd door Sonarr',
    noPicture: 'Nog geen beeld',
    noOverview: 'Nog geen beschrijving.',
    notYet: 'Nog niet op de server',
    next: 'Volgende aflevering',
    ofTotal: (here, total) => `${total} afleveringen · ${here} op de server`,
  },
};

export const airText = (lang: Lang) => T[lang] ?? T.en;

function parse(date: string | null | undefined): Date | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Days from today to the date: 0 today, positive ahead, negative past; null without a date. */
export function daysUntil(date: string | null | undefined, now: Date = new Date()): number | null {
  const d = parse(date);
  if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / DAY);
}

/** The air date with the day: "wo 17 dec"; with the year when it is not this year. */
export function airDay(date: string | null | undefined, lang: Lang, now: Date = new Date()): string | null {
  const d = parse(date);
  if (!d) return null;
  const n = airText(lang);
  const base = `${n.days[d.getDay()]} ${d.getDate()} ${n.months[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export type AirTone = 'soon' | 'aired';

/**
 * How far off an episode is: "In 4 days" (tone soon) until it airs, "Aired 3 days ago" (tone aired)
 * for a week after; nothing without a date or once it is older.
 */
export function airLabel(date: string | null | undefined, lang: Lang, now: Date = new Date()): { text: string; tone: AirTone } | null {
  const days = daysUntil(date, now);
  if (days === null || days < -7) return null;
  const n = airText(lang);
  if (days === 0) return { text: n.today, tone: 'soon' };
  if (days === 1) return { text: n.tomorrow, tone: 'soon' };
  if (days > 1) return { text: n.inDays(days), tone: 'soon' };
  if (days === -1) return { text: n.yesterday, tone: 'aired' };
  return { text: n.daysAgo(-days), tone: 'aired' };
}

/** Whether an episode has aired (today counts as not yet); without a date it has not. */
export function hasAired(date: string | null | undefined, now: Date = new Date()): boolean {
  const days = daysUntil(date, now);
  return days !== null && days < 0;
}

export interface SeasonAvailability {
  announced?: boolean;
  missingCount?: number;
  episodeCount: number;
  airDate?: string | null;
}

/**
 * The label of a season with episodes not here: "Partly available" when some are; for a season with
 * nothing here "From 5 Jan" while it has not started, otherwise "Not here yet". Nothing when all are.
 */
export function seasonBadge(s: SeasonAvailability, lang: Lang, now: Date = new Date()): { text: string; tone: 'partial' | 'soon' | 'aired' } | null {
  const n = airText(lang);
  if (!s.missingCount) return null;
  if (s.episodeCount > 0) return { text: n.partial, tone: 'partial' };
  const days = daysUntil(s.airDate, now);
  if (days !== null && days >= 0) {
    const d = parse(s.airDate)!;
    const short = `${d.getDate()} ${n.months[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
    return { text: n.from(short), tone: 'soon' };
  }
  return { text: n.notHere, tone: 'aired' };
}

export type EpisodeFetch =
  | { episodeNumber: number; state: 'fetching'; download: { fraction: number; status: 'downloading' | 'queued' | 'paused' | 'warning' } }
  | { episodeNumber: number; state: 'wanted' | 'unmonitored' };

/**
 * What to say on the right of an episode that is not here: where Sonarr is with it, or "Not here yet"
 * once it aired. Before it airs only a download counts (Sonarr fetches it by itself after).
 */
export function missingLabel(airDate: string | null | undefined, fetch: EpisodeFetch | undefined, lang: Lang, now: Date = new Date()): { text: string; tone: 'fetching' | 'aired' | 'muted' } | null {
  const n = airText(lang);
  if (fetch?.state === 'fetching') {
    if (fetch.download.status === 'warning') return { text: n.problem, tone: 'aired' };
    if (fetch.download.status === 'downloading') return { text: n.fetching(Math.round(fetch.download.fraction * 100)), tone: 'fetching' };
    return { text: n.queued, tone: 'fetching' };
  }
  if (!hasAired(airDate, now)) return null;
  if (fetch?.state === 'wanted') return { text: n.wanted, tone: 'aired' };
  if (fetch?.state === 'unmonitored') return { text: n.unmonitored, tone: 'muted' };
  return { text: n.notHere, tone: 'aired' };
}
