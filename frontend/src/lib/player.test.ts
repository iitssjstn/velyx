import { describe, expect, it, vi } from 'vitest';
import { onPlaybackEndpoint, pickSubtitle, playHref, preferredAudioIndex, resumePoint, selectDirectPlayback, startPosition, subtitleDelayUrl, subtitleName, withParam } from './player';
import type { PlaybackInfo } from './types';
import { setLanguage } from '../i18n';
import { detectCapabilities } from './codecs';
import { normalizeLanguage, sameLanguage } from './prefs';
import type { SubtitleOption } from './types';

const sub = (key: string, language: string | null, extra: Partial<SubtitleOption> = {}): SubtitleOption => ({
  key,
  kind: 'external',
  label: key,
  language,
  forced: false,
  isDefault: false,
  url: `/x/${key}`,
  ...extra,
});

describe('selectDirectPlayback', () => {
  const answer = {
    file: { id: 7 },
    decision: {
      streamUrl: '/api/media/7/stream?optimized=8',
      hlsUrl: '/api/media/7/hls/index.m3u8?optimized=8',
      optimized: { id: 8, profile: 'compat-720p' },
    },
    subtitles: [{ key: 'sub', kind: 'external', label: 'Dutch', language: 'nl', languageName: 'Dutch', title: null, forced: false, isDefault: false, url: '/api/subtitles/9.vtt' }],
    directPlayback: { endpoints: [{ type: 'public', url: 'https://server-1.media.vidalune.com:32400/' }], token: 'signed-token' },
  } as PlaybackInfo;

  it('uses a reachable configured server for the stream and HLS manifest', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const result = await selectDirectPlayback(answer, 'https://app.example.com', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(new URL('https://server-1.media.vidalune.com:32400/api/media/7/stream?optimized=8&cast=signed-token'), expect.objectContaining({ method: 'HEAD', mode: 'cors', credentials: 'omit' }));
    expect(result.decision.streamUrl).toBe('https://server-1.media.vidalune.com:32400/api/media/7/stream?optimized=8&cast=signed-token');
    expect(result.decision.hlsUrl).toBe('https://server-1.media.vidalune.com:32400/api/media/7/hls/index.m3u8?optimized=8&cast=signed-token');
    expect(result.subtitles[0]?.url).toBe('https://server-1.media.vidalune.com:32400/api/subtitles/9.vtt?cast=signed-token');
  });

  it('falls from an unreachable LAN endpoint to the public HTTPS endpoint', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError('LAN endpoint certificate or route is unavailable'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const candidates = { ...answer, directPlayback: { token: 'signed-token', endpoints: [
      { type: 'lan' as const, url: 'https://192.168.1.50:32400' },
      { type: 'public' as const, url: 'https://server-1.media.vidalune.com:32400' },
    ] } };
    const result = await selectDirectPlayback(candidates, 'https://192.168.1.20:3000', fetchImpl);
    expect(fetchImpl).toHaveBeenNthCalledWith(1, expect.objectContaining({ origin: 'https://192.168.1.50:32400' }), expect.any(Object));
    expect(fetchImpl).toHaveBeenNthCalledWith(2, expect.objectContaining({ origin: 'https://server-1.media.vidalune.com:32400' }), expect.any(Object));
    expect(result.decision.streamUrl).toContain('https://server-1.media.vidalune.com:32400/');
  });

  it('uses only the public HTTPS endpoint from app.vidalune.com because browser TLS cannot validate a private IP', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const candidates = { ...answer, directPlayback: { token: 'signed-token', endpoints: [
      { type: 'lan' as const, url: 'https://192.168.1.50:32400' },
      { type: 'public' as const, url: 'https://server-1.media.vidalune.com:32400' },
    ] } };
    await selectDirectPlayback(candidates, 'https://app.vidalune.com', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({ origin: 'https://server-1.media.vidalune.com:32400' }), expect.any(Object));
  });

  it('plays from the home name at home, also from app.vidalune.com, while the public address answers too', async () => {
    const home = 'https://srv-home.media.vidalune.com:32400';
    const fetchImpl = vi.fn(async (url: URL) => {
      if (url.origin === home) await new Promise((r) => setTimeout(r, 30));
      return new Response(null, { status: 200 });
    });
    const candidates = { ...answer, directPlayback: { token: 'signed-token', atHome: true, endpoints: [
      { type: 'lan' as const, url: home },
      { type: 'public' as const, url: 'https://server-1.media.vidalune.com:32400' },
    ] } };
    const result = await selectDirectPlayback(candidates, 'https://app.vidalune.com', fetchImpl as unknown as typeof fetch);
    expect(result.decision.streamUrl).toBe(`${home}/api/media/7/stream?optimized=8&cast=signed-token`);
    // The internet is down: the home name still plays.
    const offline = vi.fn(async (url: URL) => (url.origin === home ? new Response(null, { status: 200 }) : Promise.reject(new TypeError('offline'))));
    expect((await selectDirectPlayback(candidates, 'https://app.vidalune.com', offline as unknown as typeof fetch)).decision.streamUrl).toContain(home);
  });

  it('away from home does not try the home name, and does not wait for an address that hangs', async () => {
    const home = 'https://srv-home.media.vidalune.com:32400';
    const away = { ...answer, directPlayback: { token: 'signed-token', atHome: false, endpoints: [
      { type: 'lan' as const, url: home },
      { type: 'public' as const, url: 'https://server-1.media.vidalune.com:32400' },
    ] } };
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    await selectDirectPlayback(away, 'https://app.vidalune.com', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(expect.objectContaining({ origin: 'https://server-1.media.vidalune.com:32400' }), expect.any(Object));
    // At home with a home name that hangs: the public address plays after a short wait, not 2.5 s.
    const hanging = vi.fn(async (url: URL, init?: RequestInit) => {
      if (url.origin === home) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('timeout'))));
      return new Response(null, { status: 200 });
    });
    const started = Date.now();
    const result = await selectDirectPlayback({ ...away, directPlayback: { ...away.directPlayback, atHome: true } }, 'https://app.vidalune.com', hanging as unknown as typeof fetch);
    expect(result.decision.streamUrl).toContain('https://server-1.media.vidalune.com:32400/');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('keeps same-origin playback when the direct server cannot be reached', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    const result = await selectDirectPlayback(answer, 'https://app.example.com', fetchImpl);
    expect(result).toBe(answer);
  });

  it('does not probe when the configured server is already the page origin', async () => {
    const fetchImpl = vi.fn();
    const sameOrigin = { ...answer, directPlayback: { ...answer.directPlayback!, endpoints: [{ type: 'public' as const, url: 'https://app.example.com' }] } };
    expect(await selectDirectPlayback(sameOrigin, 'https://app.example.com', fetchImpl)).toBe(sameOrigin);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never falls back to the hosted site or relay when direct playback is unavailable', async () => {
    const noDirectAddress = { ...answer, directPlayback: undefined };
    await expect(selectDirectPlayback(noDirectAddress, 'https://app.vidalune.com', vi.fn())).rejects.toThrow();
    const sameOrigin = { ...answer, directPlayback: { ...answer.directPlayback!, endpoints: [{ type: 'public' as const, url: 'https://app.vidalune.com' }] } };
    await expect(selectDirectPlayback(sameOrigin, 'https://app.vidalune.com', vi.fn())).rejects.toThrow();
    const unreachable = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    await expect(selectDirectPlayback(answer, 'https://app.vidalune.com', unreachable)).rejects.toThrow();
    expect(unreachable).toHaveBeenCalledTimes(1);
  });

  it('shows the remote-access requirement when the direct server denies playback', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 402 }));
    await expect(selectDirectPlayback(answer, 'https://app.vidalune.com', fetchImpl)).rejects.toThrow(/remote access/i);
  });
});

describe('startPosition', () => {
  it('prefers an explicit ?t= value', () => {
    expect(startPosition('0', { positionSec: 600, durationSec: 6000, completed: false })).toBe(0);
    expect(startPosition('120', null)).toBe(120);
  });
  it('resumes unfinished plays only', () => {
    expect(startPosition(null, { positionSec: 600, durationSec: 6000, completed: false })).toBe(600);
    // A finished play starts at the beginning (the server resets the position when it is finished).
    expect(startPosition(null, { positionSec: 0, durationSec: 6000, completed: true })).toBe(0);
    expect(startPosition(null, { positionSec: 10, durationSec: 6000, completed: false })).toBe(0);
    expect(startPosition(null, { positionSec: 5990, durationSec: 6000, completed: false })).toBe(0);
  });
  it('resumes a watched item that is being watched again', () => {
    expect(startPosition(null, { positionSec: 600, durationSec: 6000, completed: true })).toBe(600);
    // Positions at the end, as saved by older versions after a finished play, start over.
    expect(startPosition(null, { positionSec: 5500, durationSec: 6000, completed: true })).toBe(0);
    expect(resumePoint({ positionSec: 5400, durationSec: 6000 })).toBeNull();
    expect(resumePoint({ positionSec: 5399, durationSec: 6000 })).toBe(5399);
    expect(resumePoint(null)).toBeNull();
  });
});

describe('pickSubtitle', () => {
  const subs = [sub('nl-forced', 'nl', { forced: true }), sub('nl', 'dut'), sub('en', 'eng')];
  it('selects the preferred language, full track first', () => {
    expect(pickSubtitle(subs, 'nl')).toBe('nl');
    expect(pickSubtitle(subs, 'en')).toBe('en');
  });
  it('falls back to a default forced track or none', () => {
    expect(pickSubtitle(subs, '')).toBeNull();
    expect(pickSubtitle([sub('f', 'en', { forced: true, isDefault: true })], '')).toBe('f');
  });
  it('normalises language codes', () => {
    expect(sameLanguage('eng', 'en-US')).toBe(true);
    expect(sameLanguage('nld', 'dut')).toBe(true);
    expect(sameLanguage('de', 'nl')).toBe(false);
  });
});

describe('detectCapabilities', () => {
  it('reports codecs the element can play and treats MKV as playable on Chromium', () => {
    const fake = { canPlayType: (t: string) => (t.includes('avc1') || t.includes('mp4a') || t === 'video/mp4' ? 'probably' : '') } as HTMLVideoElement;
    const caps = detectCapabilities(fake, 'Mozilla/5.0 Chrome/140.0 Safari/537.36');
    expect(caps.videoCodecs).toEqual(['h264']);
    expect(caps.audioCodecs).toEqual(['aac']);
    expect(caps.containers).toContain('mp4');
    expect(caps.containers).toContain('mkv');
    const safari = detectCapabilities(fake, 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15');
    expect(safari.containers).not.toContain('mkv');
  });
});

describe('live stream helpers', () => {
  it('adds query parameters', () => {
    expect(withParam('/api/media/1/remux?audio=2', 'start', '12.000')).toBe('/api/media/1/remux?audio=2&start=12.000');
    expect(withParam('/api/subtitles/3.vtt', 'offset', 4)).toBe('/api/subtitles/3.vtt?offset=4');
  });

  it('asks the server for the preferred audio language only when needed', () => {
    const tracks = [
      { index: 1, language: 'eng', isDefault: true },
      { index: 2, language: 'nld', isDefault: false },
    ];
    expect(preferredAudioIndex(tracks, 'nl', false)).toBe(2);
    expect(preferredAudioIndex(tracks, 'en', false)).toBeUndefined();
    expect(preferredAudioIndex(tracks, 'nl', true)).toBeUndefined();
    expect(preferredAudioIndex(tracks, '', false)).toBeUndefined();
    expect(preferredAudioIndex(tracks, 'de', false)).toBeUndefined();
  });

});

describe('remembered subtitle choice', () => {
  const opts = [
    sub('nl-forced', 'nl', { forced: true }),
    sub('nl', 'dut'),
    sub('en', 'eng'),
    sub('untagged', null, { label: 'Director commentary' }),
  ];
  it('restores the same language and kind (full or forced)', () => {
    expect(pickSubtitle(opts, { language: 'nl' })).toBe('nl');
    expect(pickSubtitle(opts, { language: 'nl', forced: true })).toBe('nl-forced');
    expect(pickSubtitle(opts, { language: 'en', forced: true })).toBe('en');
  });
  it('matches untagged tracks by label', () => {
    expect(pickSubtitle(opts, { language: '', label: 'Director commentary' })).toBe('untagged');
  });
  it('stays off when nothing matches', () => {
    expect(pickSubtitle(opts, { language: 'fr' })).toBeNull();
    expect(pickSubtitle(opts, { language: '' })).toBeNull();
  });
  it('normalises language codes for storage', () => {
    expect(normalizeLanguage('dut')).toBe('nl');
    expect(normalizeLanguage('en-US')).toBe('en');
    expect(normalizeLanguage('hun')).toBe('hun');
    expect(normalizeLanguage(null)).toBe('');
  });
});

describe('playHref', () => {
  it('resumes directly when a position is given', () => {
    expect(playHref('movie', 5)).toBe('/play/movie/5');
    expect(playHref('movie', 5, 0)).toBe('/play/movie/5');
    expect(playHref('episode', 12, 600.7)).toBe('/play/episode/12?t=600');
    expect(playHref('movie', 5, 30, 9)).toBe('/play/movie/5?t=30&file=9');
  });
});

describe('subtitleName', () => {
  it('tells subtitles in the same language apart by their title', async () => {
    expect(subtitleName({ language: 'eng', languageName: 'English', title: null })).toBe('English');
    expect(subtitleName({ language: 'eng', languageName: 'English', title: 'English' })).toBe('English');
    expect(subtitleName({ language: 'eng', languageName: 'English', title: 'SDH' })).toBe('English · SDH');
    expect(subtitleName({ language: 'eng', languageName: 'English', title: 'Commentary' })).toBe('English · Commentary');
    expect(subtitleName({ language: null, title: 'Signs & Songs' })).toBe('Signs & Songs');
    expect(subtitleName({ language: null, title: null })).toBe('Unknown language');
    await setLanguage('nl');
    try {
      // The language in the interface language; a title that only repeats it is left out.
      expect(subtitleName({ language: 'eng', languageName: 'English', title: 'English' })).toBe('Engels');
      expect(subtitleName({ language: 'eng', languageName: 'English', title: 'SDH' })).toBe('Engels · SDH');
    } finally {
      await setLanguage('en');
    }
  });
});

describe('onPlaybackEndpoint', () => {
  const base = { file: { id: 7 }, decision: { streamUrl: '/api/media/7/stream' }, subtitles: [] } as unknown as PlaybackInfo;

  it('puts a subtitle fetched during playback on the direct address with the token, like the others', async () => {
    const info = { ...base, subtitles: [{ key: 's', url: '/api/subtitles/9.vtt' }], directPlayback: { endpoints: [{ type: 'public', url: 'https://server-1.media.vidalune.com:32400/' }], token: 'signed-token' } } as unknown as PlaybackInfo;
    const playing = await selectDirectPlayback(info, 'https://app.vidalune.com', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    expect(onPlaybackEndpoint(playing, '/api/online-subtitles/12.vtt')).toBe('https://server-1.media.vidalune.com:32400/api/online-subtitles/12.vtt?cast=signed-token');
    expect(onPlaybackEndpoint(playing, '/api/subtitles/9.vtt')).toBe(playing.subtitles[0]?.url);
  });

  it('leaves the path as it is when the stream plays from this page’s own server', () => {
    expect(onPlaybackEndpoint(base, '/api/online-subtitles/12.vtt')).toBe('/api/online-subtitles/12.vtt');
  });
});

describe('where a sync correction is saved', () => {
  it('uses the address the server gives, for every kind of subtitle', () => {
    expect(subtitleDelayUrl({ kind: 'external', url: '/api/subtitles/3.vtt', delayUrl: '/api/media/7/subtitles/ext-3/delay' })).toBe('/api/media/7/subtitles/ext-3/delay');
    expect(subtitleDelayUrl({ kind: 'online', url: 'https://x.media.vidalune.com/api/online-subtitles/12.vtt?cast=t', delayUrl: '/api/online-subtitles/12/delay' })).toBe('/api/online-subtitles/12/delay');
  });
  it('finds it for a fetched subtitle from an older server, and has none otherwise', () => {
    expect(subtitleDelayUrl({ kind: 'online', url: '/api/online-subtitles/12.vtt' })).toBe('/api/online-subtitles/12/delay');
    expect(subtitleDelayUrl({ kind: 'embedded', url: '/api/media/7/subtitles/2.vtt' })).toBeNull();
  });
});
