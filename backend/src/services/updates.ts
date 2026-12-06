import fs from 'node:fs';
import { APP_VERSION } from '../version.js';
import type { FetchLike } from './tmdb.js';
import { createLogger } from '../logger.js';

const log = createLogger('updates');
const DAY = 24 * 60 * 60 * 1000;

/** Compares "0.4.1" style versions. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** How this server was installed, so the update notice says how to update it. */
export type InstallKind = 'docker' | 'deb' | 'windows' | 'other';

export function installKind(env: NodeJS.ProcessEnv = process.env, inContainer = () => fs.existsSync('/.dockerenv')): InstallKind {
  const set = env.VIDALUNE_PACKAGE;
  if (set === 'deb' || set === 'windows' || set === 'docker') return set;
  return inContainer() ? 'docker' : 'other';
}

export interface UpdateInfo {
  current: string;
  install: InstallKind;
  latest: string | null;
  available: boolean;
  url: string | null;
  checkedAt: number | null;
}

/**
 * Knows the latest version of Vidalune, for the update notice next to Account (administrators only).
 * A linked server hears it with every heartbeat (every 5 minutes), so a release shows within minutes;
 * otherwise it asks vidalune.com at start and then once a day. Sends nothing about the server; can be
 * switched off in Admin → Server.
 */
export class UpdateChecker {
  private cached: UpdateInfo;
  private inflight: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    /** Where the latest version is announced ({ version, url }); empty disables the check. */
    private readonly releasesUrl: string,
    private readonly enabled: () => boolean,
    private readonly fetchImpl: FetchLike = (i, init) => fetch(i, init),
    install: InstallKind = installKind(),
  ) {
    this.cached = { current: APP_VERSION, install, latest: null, available: false, url: null, checkedAt: null };
  }

  /** Asks at start and keeps the answer fresh (once a day), also when nobody opens the dashboard. */
  start(): void {
    if (this.timer) return;
    this.info();
    this.timer = setInterval(() => this.info(), 60 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The latest version as vidalune.com told it with a heartbeat (no extra request). */
  learn(release: { version?: unknown; url?: unknown } | null | undefined, now = Date.now()): void {
    if (!this.enabled() || !this.releasesUrl || !release) return;
    this.take(release, now);
  }

  private take(body: { version?: unknown; url?: unknown }, now: number): void {
    const latest = typeof body.version === 'string' && /^\d+\.\d+\.\d+$/.test(body.version) ? body.version : null;
    const url = typeof body.url === 'string' && /^https?:\/\//.test(body.url) ? body.url : null;
    this.cached = {
      ...this.cached,
      current: APP_VERSION,
      latest,
      available: Boolean(latest && compareVersions(latest, APP_VERSION) > 0),
      url: latest ? url : null,
      checkedAt: now,
    };
  }

  /** Returns the last known result and refreshes it in the background when it is stale. */
  info(now = Date.now()): UpdateInfo {
    if (!this.enabled() || !this.releasesUrl) return { ...this.cached, available: false };
    if (!this.inflight && (!this.cached.checkedAt || now - this.cached.checkedAt > DAY)) {
      this.inflight = this.check(now).finally(() => (this.inflight = null));
    }
    return { ...this.cached };
  }

  async check(now = Date.now()): Promise<void> {
    try {
      const res = await this.fetchImpl(this.releasesUrl, {
        headers: { Accept: 'application/json', 'User-Agent': `Vidalune/${APP_VERSION}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`vidalune.com returned ${res.status}`);
      this.take((await res.json()) as { version?: unknown; url?: unknown }, now);
    } catch (err) {
      // Try again tomorrow; being offline is normal for some servers.
      this.cached = { ...this.cached, checkedAt: now };
      log.debug(`Update check failed: ${(err as Error).message}`);
    }
  }
}
