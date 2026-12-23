import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageFile } from './pageFile';

const missing = new TypeError('Failed to fetch dynamically imported module');
let now: number;
let reload: ReturnType<typeof vi.fn<() => void>>;
let statuses: number[];
beforeEach(() => {
  sessionStorage.clear();
  now = 1_000_000;
  reload = vi.fn<() => void>();
  statuses = [];
});
const deps = () => ({
  reload,
  now: () => now,
  sleep: () => Promise.resolve(),
  fetchImpl: vi.fn(async () => {
    const status = statuses.shift() ?? 200;
    if (status === 0) throw new TypeError('no network');
    return new Response('', { status });
  }) as unknown as typeof fetch,
});
const settled = (p: Promise<unknown>) => Promise.race([p.then(() => 'loaded', () => 'error'), new Promise((r) => setTimeout(() => r('waiting'), 20))]);

describe("loading a page's script", () => {
  it('just loads it when it is there', async () => {
    expect(await pageFile(async () => 'page', deps())).toBe('page');
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits for a server that is away for a moment, without loading the page again', async () => {
    statuses = [0, 502, 502];
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(missing).mockResolvedValue('page');
    const d = deps();
    expect(await pageFile(load, d)).toBe('page');
    expect(d.fetchImpl).toHaveBeenCalledTimes(4);
    expect(reload).not.toHaveBeenCalled();
  });

  it('loads the page again, once, when its file is of the version before', async () => {
    const gone = () => Promise.reject(missing);
    expect(await settled(pageFile(gone, deps()))).toBe('waiting');
    expect(reload).toHaveBeenCalledOnce();
    // It did not help: the error page, not loading forever.
    now += 5000;
    expect(await settled(pageFile(gone, deps()))).toBe('error');
    expect(reload).toHaveBeenCalledOnce();
    // The next update, later in the same tab.
    now += 60 * 60_000;
    expect(await settled(pageFile(gone, deps()))).toBe('waiting');
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
