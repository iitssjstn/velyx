import { describe, expect, it, vi } from 'vitest';
import { createApi } from './api';
import { NO_RETRIES, NoEndpointError, captionLabel, RECONNECT_FOR_MS, RECONNECT_MS, endOfStream, noReadableFile, playbackCaps, retryAt, resumePoint, playerAudioPosition, streamFrom, subtitleRequest, subtitleUrl, savedDelay, delayPath, withHls, withoutHls, type PlaybackAnswer, type SubtitleOption, preferredAudio, endpointOrder, beyondPassthrough, copiesDolby, passedThrough, withoutAudio } from './playback';
import { cueTextAt, parseVtt } from './vtt';

const api = (respond: (url: string) => unknown = () => ({})) =>
  createApi({
    baseUrl: 'http://vidalune.local',
    token: 't',
    userAgent: 'x',
    fetchImpl: vi.fn(async (url: string) => new Response(JSON.stringify(respond(url)), { status: 200 })) as unknown as typeof fetch,
  });

const answer = (seek: 'range' | 'restart', streamUrl: string): PlaybackAnswer => ({
  decision: { engine: seek === 'range' ? 'direct' : 'remux', mode: seek === 'range' ? 'direct' : 'remux', streamUrl, compatible: true, seek, audioIndex: 1, durationSec: 3600 },
  analysis: { mode: 'direct', problems: [], summary: [] },
  file: { id: 7, durationSec: 3600, audioTracks: [] },
  subtitles: [],
});

describe('what the app reports', () => {
  it('passes on the device decoders, with the containers the player reads', () => {
    const caps = playbackCaps({ videoCodecs: ['h264', 'hevc', 'hevc'], tenBitCodecs: ['hevc'], audioCodecs: ['aac', 'eac3'], hdr: true }, 2);
    expect(caps).toEqual({
      containers: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'ts', 'avi'],
      videoCodecs: ['h264', 'hevc'],
      tenBitCodecs: ['hevc'],
      audioCodecs: ['aac', 'eac3'],
      hdr: true,
      audioTrackSwitching: true,
      imageSubtitles: false,
      audioIndex: 2,
    });
  });

  it('falls back to what every Android device plays without a decoder report', () => {
    expect(playbackCaps(null)).toMatchObject({ videoCodecs: ['h264', 'vp8', 'vp9'], tenBitCodecs: [], hdr: false });
    expect(playbackCaps(null)).not.toHaveProperty('audioIndex');
  });
});

describe('where a stream starts', () => {
  it('plays the file itself for direct play, from wherever the player seeks', async () => {
    expect(await streamFrom(api(), answer('range', '/api/media/7/stream'), 600)).toEqual({ uri: 'http://vidalune.local/api/media/7/stream', offset: 0 });
  });

  it('falls from LAN to public direct media and scopes the stream token to that file', async () => {
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 'scoped-token', endpoints: [
      { type: 'lan' as const, url: 'https://192.168.1.50:32400' },
      { type: 'public' as const, url: 'https://server.media.vidalune.com:32400' },
    ] } };
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError('LAN certificate did not validate'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const stream = await streamFrom(api(), playback, 600, fetchImpl);
    expect(fetchImpl).toHaveBeenNthCalledWith(1, expect.objectContaining({ origin: 'https://192.168.1.50:32400' }), expect.objectContaining({ method: 'HEAD' }));
    expect(fetchImpl).toHaveBeenNthCalledWith(2, expect.objectContaining({ origin: 'https://server.media.vidalune.com:32400' }), expect.objectContaining({ method: 'HEAD' }));
    expect(stream.uri).toBe('https://server.media.vidalune.com:32400/api/media/7/stream?cast=scoped-token');
    expect(stream.mediaBase).toBe('https://server.media.vidalune.com:32400');
    expect(stream.mediaToken).toBe('scoped-token');
  });

  it('reuses the address that answered when a seek restarts the stream, without asking the others again', async () => {
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 'scoped-token', endpoints: [
      { type: 'lan' as const, url: 'https://192.168.1.50:32400' },
      { type: 'public' as const, url: 'https://server.media.vidalune.com:32400' },
    ] } };
    const fetchImpl = vi.fn();
    const stream = await streamFrom(api(), playback, 600, fetchImpl, 'https://server.media.vidalune.com:32400');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(stream.uri).toBe('https://server.media.vidalune.com:32400/api/media/7/stream?cast=scoped-token');
    // An address that is not one of this playback's: asked as before.
    fetchImpl.mockResolvedValue(new Response(null, { status: 200 }));
    await streamFrom(api(), playback, 600, fetchImpl, 'https://elsewhere.example:32400');
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('asks all addresses at once: one that hangs does not hold up the one that answers', async () => {
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 't', endpoints: [
      { type: 'lan' as const, url: 'https://172.18.0.14:32400' },
      { type: 'public' as const, url: 'https://server.media.vidalune.com:32400' },
    ] } };
    const fetchImpl = vi.fn(async (url: URL, init?: RequestInit) => {
      if (url.origin.includes('172.18')) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('timeout'))));
      return new Response(null, { status: 200 });
    });
    const started = Date.now();
    const stream = await streamFrom(api(), playback, 600, fetchImpl as unknown as typeof fetch);
    expect(stream.mediaBase).toBe('https://server.media.vidalune.com:32400');
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('plays from the home name at home, even while the public address answers too', async () => {
    const home = 'https://srv-home.media.vidalune.com:32400';
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 't', atHome: true, endpoints: [
      { type: 'lan' as const, url: home },
      { type: 'public' as const, url: 'https://srv.media.vidalune.com:32400' },
    ] } };
    const fetchImpl = vi.fn(async (url: URL) => {
      if (url.origin === home) await new Promise((r) => setTimeout(r, 30));
      return new Response(null, { status: 200 });
    });
    const stream = await streamFrom(api(), playback, 0, fetchImpl as unknown as typeof fetch);
    expect(stream.uri).toBe(`${home}/api/media/7/stream?cast=t`);
  });

  it('away from home the public address wins at once, and the home name is still the way when it does not answer', async () => {
    const home = 'https://srv-home.media.vidalune.com:32400';
    const endpoints = [{ type: 'lan' as const, url: home }, { type: 'public' as const, url: 'https://srv.media.vidalune.com:32400' }];
    expect(endpointOrder(endpoints, false).map((e) => e.type)).toEqual(['public', 'lan']);
    expect(endpointOrder(endpoints, true)).toEqual(endpoints);
    // An older server says nothing: as listed.
    expect(endpointOrder(endpoints)).toEqual(endpoints);
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 't', atHome: false, endpoints } };
    const hanging = vi.fn(async (url: URL, init?: RequestInit) => {
      if (url.origin === home) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('timeout'))));
      return new Response(null, { status: 200 });
    });
    const started = Date.now();
    expect((await streamFrom(api(), playback, 0, hanging as unknown as typeof fetch)).mediaBase).toBe('https://srv.media.vidalune.com:32400');
    expect(Date.now() - started).toBeLessThan(500);
    // The internet is down (the public address does not answer): the home name plays.
    const offline = vi.fn(async (url: URL) => (url.origin === home ? new Response(null, { status: 200 }) : Promise.reject(new TypeError('offline'))));
    expect((await streamFrom(api(), playback, 0, offline as unknown as typeof fetch)).mediaBase).toBe(home);
  });

  it('says no address answered, or that remote access is needed', async () => {
    const playback = { ...answer('range', '/api/media/7/stream'), directPlayback: { token: 't', endpoints: [{ type: 'public' as const, url: 'https://server.media.vidalune.com:32400' }] } };
    await expect(streamFrom(api(), playback, 0, vi.fn().mockRejectedValue(new TypeError('offline')))).rejects.toBeInstanceOf(NoEndpointError);
    await expect(streamFrom(api(), playback, 0, vi.fn().mockResolvedValue(new Response(null, { status: 402 })))).rejects.toThrow(/Remote access/);
  });

  it('starts a remux stream at the keyframe the server names, and offsets positions by it', async () => {
    const a = api((url) => (url.includes('/keyframe?t=600.000') ? { start: 598.5, seek: 600 } : {}));
    expect(await streamFrom(a, answer('restart', '/api/media/7/remux?audio=1&ch=2'), 600)).toEqual({ uri: 'http://vidalune.local/api/media/7/remux?audio=1&ch=2&start=600.000', offset: 598.5 });
    expect(await streamFrom(a, answer('restart', '/api/media/7/remux?audio=1'), 0)).toEqual({ uri: 'http://vidalune.local/api/media/7/remux?audio=1', offset: 0 });
  });

  it('keeps an optimized-copy id when locating a seek keyframe', async () => {
    const a = api((url) => (url.includes('/keyframe?t=600.000&optimized=9') ? { start: 599, seek: 600 } : {}));
    const playback = answer('restart', '/api/media/7/remux?audio=1&optimized=9');
    playback.decision.optimized = { id: 9, profile: 'compat-720p' };
    expect(await streamFrom(a, playback, 600)).toEqual({ uri: 'http://vidalune.local/api/media/7/remux?audio=1&optimized=9&start=600.000', offset: 599 });
  });

  it('shifts subtitles along with a stream that starts later', () => {
    const sub = { url: '/api/subtitles/3.vtt' } as SubtitleOption;
    expect(subtitleUrl(api(), sub, 0)).toBe('http://vidalune.local/api/subtitles/3.vtt?delay=0');
    expect(subtitleUrl(api(), sub, 598.5)).toBe('http://vidalune.local/api/subtitles/3.vtt?offset=598.500&delay=0');
    expect(subtitleUrl(api(), sub, 598.5, { baseUrl: 'https://server.media.vidalune.com', token: 'scoped-token' })).toBe('https://server.media.vidalune.com/api/subtitles/3.vtt?offset=598.500&delay=0&cast=scoped-token');
  });

  it('fetches a subtitle only once it is known where the stream comes from', () => {
    const sub = { url: '/api/subtitles/3.vtt' } as SubtitleOption;
    // Still finding the stream's address: through the API it would go via vidalune.com, which refuses it.
    expect(subtitleRequest(api(), sub, undefined)).toBeNull();
    expect(subtitleRequest(api(), sub, null)).toEqual({ url: 'http://vidalune.local/api/subtitles/3.vtt?delay=0', headers: expect.objectContaining({ Authorization: 'Bearer t' }) });
    expect(subtitleRequest(api(), sub, { baseUrl: 'https://server.media.vidalune.com', token: 'scoped-token' })).toEqual({ url: 'https://server.media.vidalune.com/api/subtitles/3.vtt?delay=0&cast=scoped-token', headers: {} });
  });
});

describe('tracks', () => {
  it('finds the player track for a file audio track', () => {
    const tracks = [
      { index: 3, codec: 'ac3', language: 'nld', channels: 2, title: null, isDefault: false },
      { index: 1, codec: 'eac3', language: 'eng', channels: 6, title: null, isDefault: true },
    ];
    expect(playerAudioPosition(tracks, 1)).toBe(0);
    expect(playerAudioPosition(tracks, 3)).toBe(1);
    expect(playerAudioPosition(tracks, 9)).toBe(-1);
  });

  it('resumes like the website: not in the first 30 seconds, not in the last part', () => {
    expect(resumePoint({ positionSec: 600, durationSec: 2600 })).toBe(600);
    expect(resumePoint({ positionSec: 20, durationSec: 2600 })).toBeNull();
    // In the credits (last 10 %) or the last 15 seconds: start over instead of landing at the end.
    expect(resumePoint({ positionSec: 2400, durationSec: 2600 })).toBeNull();
    expect(resumePoint({ positionSec: 590, durationSec: 600 })).toBeNull();
    expect(resumePoint({ positionSec: 600, durationSec: 2600, completed: true })).toBeNull();
    expect(resumePoint(null)).toBeNull();
  });
});

describe('subtitles', () => {
  it('follows forward and backward seeks on the absolute file clock after remux restarts', () => {
    const cues = parseVtt('WEBVTT\n\n00:00:09.000 --> 00:00:12.000\nEarly line\n\n00:10:00.000 --> 00:10:03.000\nLater line');
    expect(cueTextAt(cues, 10)).toBe('Early line');
    expect(cueTextAt(cues, 598 + 3)).toBe('Later line');
    expect(cueTextAt(cues, 598 + 10)).toBe('');
    expect(cueTextAt(cues, 8 + 2)).toBe('Early line');
  });

  it('reads cues and shows what is on screen at a moment', () => {
    const cues = parseVtt('WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500 line:90%\n<i>Hallo</i> daar &amp; hier\n\n00:01:02.000 --> 00:01:04.000\nTot ziens\n\n00:01:03.000 --> 00:01:05.000\n- Doei\n\nbroken --> cue\nx\n');
    expect(cues).toEqual([
      { start: 1, end: 3.5, text: 'Hallo daar & hier' },
      { start: 62, end: 64, text: 'Tot ziens' },
      { start: 63, end: 65, text: '- Doei' },
    ]);
    expect(cueTextAt(cues, 2)).toBe('Hallo daar & hier');
    expect(cueTextAt(cues, 3.5)).toBe('');
    expect(cueTextAt(cues, 63.5)).toBe('Tot ziens\n- Doei');
  });

  it('reads hour-less and comma times too', () => {
    expect(parseVtt('WEBVTT\n\n01:02.500 --> 01:03,000\nKort')).toEqual([{ start: 62.5, end: 63, text: 'Kort' }]);
  });
});

describe('a second try', () => {
  it('asks for a repackaged stream with converted audio when the original file failed', async () => {
    const { fallbackCaps } = await import('./playback');
    const caps = playbackCaps({ videoCodecs: ['h264', 'hevc'], tenBitCodecs: ['hevc'], audioCodecs: ['aac', 'eac3', 'dts'], hdr: false }, 2);
    expect(fallbackCaps(caps)).toEqual({ ...caps, containers: ['mp4'], audioCodecs: ['aac'], audioTrackSwitching: false });
  });
  it('keeps the quality chosen on this device', async () => {
    const { fallbackCaps } = await import('./playback');
    const caps = { ...playbackCaps({ videoCodecs: ['h264'], tenBitCodecs: [], audioCodecs: ['aac'], hdr: false }, 2), quality: '720p' as const };
    expect(fallbackCaps(caps).quality).toBe('720p');
  });
});

describe('surround sound the TV or soundbar takes untouched', () => {
  // A TV box without decoders of its own for these, behind it a soundbar that takes them.
  const device = { videoCodecs: ['h264'], tenBitCodecs: [], audioCodecs: ['aac'], passthrough: { ac3: 6, eac3: 8, dts: 6 }, hdr: false };
  const playing = (codec: string, channels: number, over: Partial<PlaybackAnswer['decision']> = {}): PlaybackAnswer => {
    const a = answer('range', '/api/media/7/stream');
    return { ...a, decision: { ...a.decision, ...over }, file: { ...a.file, audioTracks: [{ index: 1, codec, language: 'eng', channels, title: null, isDefault: true }] } };
  };
  const remux = { engine: 'remux', mode: 'remux' as const };

  it('is told to the server next to what the device decodes itself', () => {
    expect(playbackCaps(device).audioCodecs).toEqual(['aac', 'ac3', 'eac3', 'dts']);
    // An older build of the app's own module, or a phone: only the decoders.
    expect(playbackCaps({ ...device, passthrough: undefined }).audioCodecs).toEqual(['aac']);
    expect(playbackCaps({ ...device, passthrough: {} }).audioCodecs).toEqual(['aac']);
  });

  it('is converted after all when the track has more channels than the soundbar takes', () => {
    expect(beyondPassthrough(playing('dts', 8), device)).toBe('dts');
    expect(beyondPassthrough(playing('dts', 6), device)).toBeNull();
    expect(beyondPassthrough(playing('eac3', 8), device)).toBeNull();
    // The device decodes it itself then, or the server converts it already.
    expect(beyondPassthrough(playing('dts', 8), { ...device, audioCodecs: ['aac', 'dts'] })).toBeNull();
    expect(beyondPassthrough(playing('dts', 8, { ...remux, streamUrl: '/api/media/7/remux?audio=1&ch=2' }), device)).toBeNull();
    expect(beyondPassthrough(playing('aac', 8), device)).toBeNull();
    expect(beyondPassthrough(playing('dts', 8), null)).toBeNull();
    expect(withoutAudio(playbackCaps(device), ['dts']).audioCodecs).toEqual(['aac', 'ac3', 'eac3']);
  });

  it('cannot play faster or slower, converted sound can', () => {
    expect(passedThrough(playing('eac3', 6), device)).toBe(true);
    expect(passedThrough(playing('eac3', 6, { ...remux, streamUrl: '/api/media/7/hls/index.m3u8?audio=1&copy=1' }), device)).toBe(true);
    expect(passedThrough(playing('eac3', 6, { ...remux, streamUrl: '/api/media/7/remux?audio=1&ch=2' }), device)).toBe(false);
    expect(passedThrough(playing('aac', 2), device)).toBe(false);
    expect(passedThrough(null, device)).toBe(false);
  });

  it('knows a stream that carries the original Dolby track, to ask for it converted when it fails', () => {
    expect(copiesDolby(playing('eac3', 6, { ...remux, streamUrl: '/api/media/7/remux?audio=1&copy=1' }))).toBe(true);
    expect(copiesDolby(playing('aac', 2, { ...remux, streamUrl: '/api/media/7/remux?audio=1&copy=1' }))).toBe(false);
    // The original file has its own second try.
    expect(copiesDolby(playing('eac3', 6))).toBe(false);
  });
});

describe('endOfStream', () => {
  it('ignores an end reported before any stream played (a player without a video yet)', () => {
    expect(endOfStream(false, 0, 3362)).toBe('ignore');
    expect(endOfStream(false, 2768, 3362)).toBe('ignore');
  });
  it('treats a stop long before the end as a broken-off stream', () => {
    expect(endOfStream(true, 2768, 3362)).toBe('resume');
    expect(endOfStream(true, 0, 3362)).toBe('resume');
  });
  it('treats the last seconds as the real end', () => {
    expect(endOfStream(true, 3361, 3362)).toBe('end');
    expect(endOfStream(true, 3340, 3362)).toBe('end');
  });
  it('ends with an unknown duration', () => {
    expect(endOfStream(true, 100, 0)).toBe('end');
  });
});

describe('retryAt', () => {
  it('allows three quick attempts at the same spot, then waits for the connection', () => {
    let r = NO_RETRIES;
    const results: Array<[boolean, number]> = [];
    for (let i = 0; i < 4; i++) {
      const next = retryAt(r, 1200 + i, 1000 + i);
      r = next.retries;
      results.push([next.allowed, next.delayMs]);
    }
    expect(results).toEqual([[true, 0], [true, 0], [true, 0], [true, RECONNECT_MS]]);
  });
  it('keeps waiting while the connection is gone, and gives up after ten minutes', () => {
    let r = NO_RETRIES;
    for (let i = 0; i < 3; i++) r = retryAt(r, 1200, 0).retries;
    expect(retryAt(r, 1200, RECONNECT_FOR_MS - 1).allowed).toBe(true);
    expect(retryAt(r, 1200, RECONNECT_FOR_MS)).toMatchObject({ allowed: false });
  });
  it('starts counting again at another spot', () => {
    const first = retryAt({ at: 1200, count: 3, since: 0 }, 1800, 5000);
    expect(first).toEqual({ retries: { at: 1800, count: 1, since: 5000 }, allowed: true, delayMs: 0 });
  });
});

describe('the loading spinner', () => {
  it('goes once the picture moves, whatever the player’s status says', async () => {
    const { stillLoading } = await import('./playback');
    expect(stillLoading(false, 10, 10, false)).toBe(false);
    // Still loading: paused, or the time did not move.
    expect(stillLoading(true, 10, 10, true)).toBe(true);
    expect(stillLoading(true, 10, 10.5, false)).toBe(true);
    // Playing and moving on: not loading.
    expect(stillLoading(true, 10, 10.5, true)).toBe(false);
  });
});

describe('a title whose file cannot be read', () => {
  it('has no readable file when every file is empty or damaged', () => {
    expect(noReadableFile([{ videoCodec: null, probeError: 'moov atom not found' }])).toBe(true);
  });

  it('still plays when one of its files is fine, or when nothing went wrong', () => {
    expect(noReadableFile([{ videoCodec: null, probeError: 'moov atom not found' }, { videoCodec: 'h264', probeError: null }])).toBe(false);
    expect(noReadableFile([{ videoCodec: 'h264', probeError: null }])).toBe(false);
    expect(noReadableFile([])).toBe(false);
  });
});

describe('the audio language chosen last', () => {
  const track = (index: number, language: string | null, isDefault = false) => ({ index, codec: 'aac', language, channels: 2, title: null, isDefault });
  const tracks = [track(1, 'ita', true), track(2, 'eng'), track(3, 'eng')];

  it('starts the next episode in the language chosen before', () => {
    expect(preferredAudio(tracks, 'eng', 1)).toBe(2);
    expect(preferredAudio(tracks, 'en', 1)).toBe(2);
  });

  it('keeps the track playing when it is already in that language, or when the file lacks it', () => {
    expect(preferredAudio(tracks, 'eng', 3)).toBeUndefined();
    expect(preferredAudio(tracks, 'ita', 1)).toBeUndefined();
    expect(preferredAudio(tracks, 'fre', 1)).toBeUndefined();
    expect(preferredAudio(tracks, null, 1)).toBeUndefined();
  });

  it('prefers the default track in that language', () => {
    expect(preferredAudio([track(1, 'ita'), track(2, 'eng'), track(3, 'eng', true)], 'eng', 1)).toBe(3);
  });
});

describe('pieces (HLS) instead of a stream that restarts on every seek', () => {
  const remux = (): PlaybackAnswer => {
    const a = answer('restart', '/api/media/7/remux?audio=1&ch=2');
    return { ...a, decision: { ...a.decision, hlsUrl: '/api/media/7/hls/index.m3u8?audio=1&ch=2' } };
  };

  it('plays the list and seeks in it like a file, from the start of the file', async () => {
    const hls = withHls(remux());
    expect(hls.decision).toMatchObject({ streamUrl: '/api/media/7/hls/index.m3u8?audio=1&ch=2', seek: 'range', hls: true, remuxUrl: '/api/media/7/remux?audio=1&ch=2' });
    // No keyframe question and no offset: the list starts at 0 of the file, as the subtitles do.
    const a = { ...api(), get: vi.fn() };
    expect(await streamFrom(a, hls, 600)).toEqual({ uri: 'http://vidalune.local/api/media/7/hls/index.m3u8?audio=1&ch=2', offset: 0 });
    expect(a.get).not.toHaveBeenCalled();
    expect(withHls(hls)).toBe(hls);
  });

  it('leaves files that play as they are, and streams without pieces, alone', () => {
    const direct = answer('range', '/api/media/7/stream');
    expect(withHls(direct)).toBe(direct);
    const live = answer('restart', '/api/media/7/remux?audio=1');
    expect(withHls(live)).toBe(live);
  });

  it('goes back to the live stream when the pieces do not play', () => {
    const back = withoutHls(withHls(remux()));
    expect(back.decision).toMatchObject({ streamUrl: '/api/media/7/remux?audio=1&ch=2', seek: 'restart', hls: false });
    expect(withHls(back)).toBe(back);
    const direct = answer('range', '/api/media/7/stream');
    expect(withoutHls(direct)).toBe(direct);
  });

  it('gets a fetched subtitle as it is and starts it at its saved correction', () => {
    const online = { kind: 'online', url: '/api/online-subtitles/12.vtt', delay: -1.5 } as SubtitleOption;
    expect(subtitleUrl(api(), online, 0)).toBe('http://vidalune.local/api/online-subtitles/12.vtt?delay=0');
    expect(subtitleUrl(api(), online, 0, { baseUrl: 'https://server.media.vidalune.com', token: 'tok' })).toBe('https://server.media.vidalune.com/api/online-subtitles/12.vtt?delay=0&cast=tok');
    expect(savedDelay(online)).toBe(-1.5);
    expect(delayPath(online)).toBe('/api/online-subtitles/12/delay');
    // A subtitle that came with the file keeps one too, saved where the server says.
    const own = { kind: 'external', url: '/api/subtitles/3.vtt', delay: 2, delayUrl: '/api/media/7/subtitles/ext-3/delay' } as SubtitleOption;
    expect(savedDelay(own)).toBe(2);
    expect(delayPath(own)).toBe('/api/media/7/subtitles/ext-3/delay');
    // From an older server without that address: nowhere to save it.
    expect(delayPath({ kind: 'embedded', url: '/api/media/7/subtitles/2.vtt' } as SubtitleOption)).toBeNull();
    expect(savedDelay(null)).toBe(0);
  });
});

describe('the subtitle beside the time on a TV', () => {
  it('names only the language, never the release name of a downloaded subtitle', () => {
    expect(captionLabel({ label: 'GalaxyRG256 - Shang.Chi.and.the.Legend.of.the.Ten.Rings.2021.1080p.BluRay', language: 'eng', languageName: 'English', forced: false })).toBe('English');
    expect(captionLabel({ label: 'Nederlands', language: 'nld', languageName: 'Nederlands', forced: true })).toBe('Nederlands · Forced');
    expect(captionLabel({ label: 'Eigen ondertitel', language: null, languageName: null, forced: false })).toBe('Eigen ondertitel');
    expect(captionLabel({ label: 'x', language: 'fre', languageName: null, forced: false })).toBe('fre');
  });
});
