import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// query-string (in expo-router) decodes every deep link with this package; the original 0.2.x took
// exponential time on malformed escapes (GHSA-vcc3-ghjq-m6fr, GHSA-qr28-fpjm-wq7f).
const require = createRequire(import.meta.url);
const decode = require('../../vendor/decode-uri-component') as (text: string) => string;
const queryString = require('query-string') as { parse: (text: string) => Record<string, unknown> };

describe('decode-uri-component replacement', () => {
  it('decodes valid input like decodeURIComponent, with + as a space', () => {
    expect(decode('a%20b')).toBe('a b');
    expect(decode('%E2%82%AC')).toBe('€');
    expect(decode('%F0%9F%98%80tail')).toBe('😀tail');
    expect(decode('+x+')).toBe(' x ');
  });

  it('keeps what it cannot decode and decodes the rest, like the original', () => {
    expect(decode('%E2%82%AC%FF')).toBe('€%FF');
    expect(decode('%ZZ')).toBe('%ZZ');
    expect(decode('%E0%A4%A')).toBe('%E0%A4%A');
    expect(decode('%FE%FF')).toBe('\uFFFD\uFFFD');
    expect(decode('foo%C2')).toBe('foo\uFFFD');
    expect(decode('%C2%A3%XX%C2')).toBe('£%XX\uFFFD');
  });

  it('stays fast on long runs of broken escapes', () => {
    const evil = '%C2'.repeat(4000) + '%E0'.repeat(4000);
    const started = Date.now();
    decode(evil);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('is the copy query-string uses', () => {
    expect(queryString.parse('?a=%E2%82%AC').a).toBe('€');
    const started = Date.now();
    queryString.parse('?a=' + '%E0'.repeat(3000));
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('refuses something that is not text', () => {
    expect(() => decode(1 as unknown as string)).toThrow(TypeError);
  });
});
