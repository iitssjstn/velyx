/**
 * Music radio: from one track, album or artist, a list of tracks from the library that fit it, picked
 * with some chance so the radio never plays the same list twice. Pure: no database, tested on its own.
 */

/** A track the radio may pick. */
export interface RadioCandidate {
  id: number;
  artistId: number;
  albumId: number;
  /** Genre tags of the track, else of its album ("Rock; Indie Rock"). */
  genre: string | null;
  year: number | null;
  favorite: boolean;
  /** How often this profile played it. */
  plays: number;
  /** When this profile last played it (ms), or null. */
  playedAt: number | null;
}

/** What the radio started from. */
export interface RadioSeed {
  artistIds: number[];
  genres: string[];
  year: number | null;
  /** Artists here that are like the seed (ListenBrainz), with how alike: 0 to 1. */
  similar: Map<number, number>;
}

/** Tracks played this recently are left out while there is enough else. */
export const RECENT_MS = 3 * 3_600_000;
/** At most this many tracks by one artist in one batch. */
const PER_ARTIST = 2;

/** "Rock; Indie Rock / Pop" → ["rock", "indie rock", "pop"]. */
export function genresOf(text: string | null | undefined): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const part of text.split(/[;,/|]+/)) {
    const g = part.trim().toLowerCase().replace(/\s+/g, ' ').replace(/-/g, ' ');
    if (g) out.add(g);
  }
  return [...out];
}

/** How alike two sets of genres are: a genre in both counts 1, a shared word ("indie rock" and "rock") 0.5. */
export function genreOverlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  let score = 0;
  const words = new Set(b.flatMap((g) => g.split(' ')).filter((w) => w.length > 2));
  for (const g of a) {
    if (b.includes(g)) score += 1;
    else if (g.split(' ').some((w) => words.has(w))) score += 0.5;
  }
  return Math.min(score, 3);
}

/** How well a track fits the seed (0 = not at all). */
export function radioScore(c: RadioCandidate, seed: RadioSeed): number {
  let score = genreOverlap(genresOf(c.genre), seed.genres) * 3;
  if (seed.artistIds.includes(c.artistId)) score += 1.5;
  const alike = seed.similar.get(c.artistId);
  if (alike) score += 2.5 * alike;
  if (seed.year != null && c.year != null) {
    const gap = Math.abs(seed.year - c.year);
    if (gap <= 5) score += 0.7;
    else if (gap <= 10) score += 0.3;
  }
  if (c.favorite) score += 0.5;
  if (c.plays > 0) score += Math.min(0.5, c.plays * 0.1);
  return score;
}

/**
 * Pick `count` tracks: the better a track fits, the likelier, but never certain. Leaves out `exclude`
 * (what is already in the queue) and, while there is enough else, what was played in the last hours.
 * At most two tracks by one artist, and never the same album twice in a row.
 */
export function radioPick(
  candidates: RadioCandidate[],
  seed: RadioSeed,
  options: { count: number; exclude?: Iterable<number>; now?: number; random?: () => number },
): number[] {
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now();
  const excluded = new Set(options.exclude ?? []);
  let pool = candidates.filter((c) => !excluded.has(c.id));
  const fresh = pool.filter((c) => c.playedAt == null || now - c.playedAt > RECENT_MS);
  if (fresh.length >= options.count * 2) pool = fresh;

  const weighted = pool.map((c) => {
    const s = radioScore(c, seed);
    return { c, w: s * s + 0.05 };
  });
  const picked: RadioCandidate[] = [];
  const perArtist = new Map<number, number>();
  let relaxed = false;
  while (picked.length < options.count && weighted.length) {
    const last = picked[picked.length - 1];
    const open = relaxed ? weighted : weighted.filter((x) => (perArtist.get(x.c.artistId) ?? 0) < PER_ARTIST && (!last || x.c.albumId !== last.albumId));
    if (!open.length) {
      // Only one artist (or one album) left: let it play on rather than stop the radio.
      relaxed = true;
      continue;
    }
    const total = open.reduce((sum, x) => sum + x.w, 0);
    let roll = random() * total;
    let choice = open[open.length - 1];
    for (const x of open) {
      roll -= x.w;
      if (roll <= 0) {
        choice = x;
        break;
      }
    }
    picked.push(choice.c);
    perArtist.set(choice.c.artistId, (perArtist.get(choice.c.artistId) ?? 0) + 1);
    weighted.splice(weighted.indexOf(choice), 1);
  }
  return picked.map((c) => c.id);
}
