/**
 * Loading a page's own script. A tab that was open during an update asks for a file of the version
 * before, which is gone: the page then loads again by itself (once), as the new version. When the
 * server is only away for a moment, it waits for it.
 */

const KEY = 'vidalune.page-reload';
/** Loading again did not help this recently: the error shows instead of loading forever. */
const ONCE_PER_MS = 30_000;
const TRIES = 60;

function mayReload(now: number): boolean {
  try {
    if (now - Number(sessionStorage.getItem(KEY) ?? 0) < ONCE_PER_MS) return false;
    sessionStorage.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

interface Deps {
  fetchImpl: typeof fetch;
  reload: () => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const defaults: Deps = {
  fetchImpl: (...args) => fetch(...args),
  reload: () => window.location.reload(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: Date.now,
};

/** Waits (at most about a minute) until pages can be opened again. */
async function pagesAnswer({ fetchImpl, sleep }: Deps): Promise<void> {
  for (let i = 0; i < TRIES; i++) {
    const status = await fetchImpl('/', { cache: 'no-store' }).then((r) => r.status, () => 0);
    if (status !== 0 && !(status >= 502 && status <= 504)) return;
    await sleep(1000);
  }
}

export async function pageFile<T>(load: () => Promise<T>, deps: Partial<Deps> = {}): Promise<T> {
  const d = { ...defaults, ...deps };
  try {
    return await load();
  } catch (err) {
    await pagesAnswer(d);
    try {
      return await load();
    } catch {
      if (!mayReload(d.now())) throw err;
      d.reload();
      // The page is on its way out: keep showing that it loads.
      return new Promise<never>(() => undefined);
    }
  }
}
