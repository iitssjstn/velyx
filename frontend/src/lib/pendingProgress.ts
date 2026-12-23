/**
 * Where someone is in a film, kept on their device while the server cannot be reached, and given to
 * the server once it can (the same file is in frontend/ and app/). The server ignores a spot from
 * before the one it has, so watching on elsewhere meanwhile always wins.
 */

export interface Spot {
  movieId?: number;
  episodeId?: number;
  positionSec: number;
  durationSec: number;
}

export interface KeptSpot extends Spot {
  /** Which server and who watched. */
  owner: string;
  /** When, by this device's clock. */
  at: number;
}

export interface SpotStore {
  load(): KeptSpot[];
  save(list: KeptSpot[]): void;
}

export const MAX_KEPT = 12;
const MAX_AGE_MS = 30 * 24 * 60 * 60_000;

/** Who a spot belongs to. Without the server's own id (an older server) nothing is kept: it could not tell old from new. */
export const spotOwner = (serverId: string | null | undefined, userId: number | null | undefined): string | null => (serverId && userId ? `${serverId}:${userId}` : null);

/** What is stored, or nothing when it cannot be read. */
export function readSpots(raw: string | null | undefined): KeptSpot[] {
  try {
    const list: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((s): s is KeptSpot => !!s && typeof s.owner === 'string' && [s.at, s.positionSec, s.durationSec].every(Number.isFinite) && Number.isInteger(s.movieId ?? s.episodeId));
  } catch {
    return [];
  }
}

const sameItem = (a: Spot, b: Spot) => a.movieId === b.movieId && a.episodeId === b.episodeId;

export class SpotKeeper {
  /** Who watches on this device now (null: signed out, or a server that does not know kept spots). */
  owner: string | null = null;
  private flushing = false;

  constructor(
    private readonly store: SpotStore,
    /** Whether the server simply was not there (then it is worth keeping), or refused the spot. */
    private readonly isTemporary: (err: unknown) => boolean,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Sends a spot; kept when the server cannot be reached. `early`: kept first, for a page that closes
   * and will not hear the answer. True when the server has it.
   */
  async save(spot: Spot, send: (body: Spot) => Promise<unknown>, early = false): Promise<boolean> {
    const kept = this.owner ? { ...spot, owner: this.owner, at: this.now() } : null;
    if (early && kept) this.keep(kept);
    try {
      await send(spot);
      if (kept) this.drop(kept);
      return true;
    } catch (err) {
      if (kept && this.isTemporary(err)) this.keep(kept);
      else if (kept) this.drop(kept);
      return false;
    }
  }

  /** Gives the server what was kept for it. The number of spots it took. */
  async flush(send: (body: Spot & { ageSec: number }) => Promise<unknown>): Promise<number> {
    const owner = this.owner;
    if (!owner || this.flushing) return 0;
    this.flushing = true;
    let sent = 0;
    try {
      for (const kept of this.store.load().filter((s) => s.owner === owner)) {
        // Someone else watches now: what follows is not theirs.
        if (this.owner !== owner) break;
        const { owner: _owner, at, ...spot } = kept;
        try {
          await send({ ...spot, ageSec: Math.max(1, Math.ceil((this.now() - at) / 1000)) });
          sent++;
        } catch (err) {
          if (this.isTemporary(err)) break;
        }
        this.drop(kept);
      }
    } finally {
      this.flushing = false;
    }
    return sent;
  }

  private keep(kept: KeptSpot): void {
    const others = this.store.load().filter((s) => s.at > this.now() - MAX_AGE_MS && !(s.owner === kept.owner && sameItem(s, kept) && s.at <= kept.at));
    this.store.save([...others, kept].sort((a, b) => a.at - b.at).slice(-MAX_KEPT));
  }

  private drop(kept: KeptSpot): void {
    const list = this.store.load();
    const rest = list.filter((s) => !(s.owner === kept.owner && sameItem(s, kept) && s.at <= kept.at));
    if (rest.length !== list.length) this.store.save(rest);
  }
}
