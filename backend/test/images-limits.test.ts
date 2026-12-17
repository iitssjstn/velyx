import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HourlyQuota, ImageCache } from '../src/services/images.js';
import { readCapped } from '../src/services/read-capped.js';

describe('artwork downloads', () => {
  it('gives every account its own allowance of new pictures per hour', () => {
    let now = 0;
    const quota = new HourlyQuota(2, () => now);
    expect(quota.take(1)).toBe(true);
    expect(quota.take(1)).toBe(true);
    expect(quota.take(1)).toBe(false);
    expect(quota.take(2)).toBe(true);
    now += 60 * 60_000;
    expect(quota.take(1)).toBe(true);
  });

  it('reads a body only up to the limit', async () => {
    expect(await readCapped(new Response(new Uint8Array(10)), 10)).toHaveLength(10);
    expect(await readCapped(new Response(new Uint8Array(11)), 10)).toBeNull();
  });

  it('does not keep a picture that is far too large to be artwork', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-images-'));
    const big = new ImageCache(dir, async () => new Response(new Uint8Array(26 * 1024 * 1024), { status: 200 }));
    expect(await big.get('original', '/huge.jpg')).toBeNull();
    expect(fs.existsSync(path.join(dir, 'original', 'huge.jpg'))).toBe(false);
    const small = new ImageCache(dir, async () => new Response(new Uint8Array(100), { status: 200 }));
    expect(await small.get('w500', '/poster.jpg')).toBe(path.join(dir, 'w500', 'poster.jpg'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
