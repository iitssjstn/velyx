import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Player from './Player';
import { getPrefs, setPrefs } from '../lib/prefs';

const frameRequestDescriptor = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
const frameCancelDescriptor = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'cancelVideoFrameCallback');
let latestFrame: ((now: number, metadata: unknown) => void) | null = null;

// Real responses of a server for a small test film (direct play).
const MOVIE = {"id": 3, "type": "movie", "title": "Test Film", "overview": null, "tagline": null, "originalTitle": null, "year": 2019, "runtime": 4, "releaseDate": null, "rating": null, "voteCount": null, "director": null, "posterPath": null, "backdropPath": null, "tmdbId": null, "imdbId": null, "libraryName": "Films", "match": {"status": "pending", "confidence": null, "parsedTitle": "Direct Film", "parsedYear": 2019}, "genres": [], "cast": [], "crew": [], "files": [{"id": 3, "fileName": "Direct Film (2019).webm", "size": 16314646, "container": "webm", "durationSec": 240.008, "bitrate": 543803, "videoCodec": "vp9", "videoProfile": "Profile 0", "videoBitDepth": 8, "videoRange": "SDR", "width": 640, "height": 360, "fps": 25, "audioCodec": "opus", "audioChannels": 1, "audioTracks": [{"index": 1, "codec": "opus", "language": null, "channels": 1, "channelLayout": "mono", "title": null, "isDefault": false, "languageName": null}], "embeddedSubtitles": [], "externalSubtitles": [], "probeError": null}], "progress": {"positionSec": 13, "durationSec": 240, "completed": false, "updatedAt": 1790789255532}, "favorite": false, "watchlist": false, "collections": [], "replacements": []};
const PLAYBACK = {"decision": {"engine": "direct", "streamUrl": "/api/media/3/stream", "compatible": true, "reasons": [], "seek": "range", "audioIndex": 1, "note": null, "durationSec": 240.008, "mode": "direct"}, "analysis": {"mode": "direct", "browser": null, "video": {"codec": "vp9", "label": "VP9", "width": 640, "height": 360, "bitDepth": 8, "range": "SDR", "action": "direct"}, "audio": {"codec": "opus", "label": "Opus", "channels": 1, "action": "direct", "target": null}, "container": {"name": "webm", "action": "direct"}, "bitrate": 543803, "problems": [], "warnings": [], "transcodeRequired": false, "serverTranscoding": false, "serverLoad": "none", "device": null, "confidence": "reported", "components": {"video": {"status": "ok", "note": "Plays as-is"}, "audio": {"status": "ok", "note": "Plays as-is"}, "container": {"status": "ok", "note": "Supported"}}, "summary": ["No server-side conversion required."], "subtitles": {"text": [], "image": []}}, "file": {"id": 3, "fileName": "Direct Film (2019).webm", "size": 16314646, "container": "webm", "durationSec": 240.008, "bitrate": 543803, "videoCodec": "vp9", "videoProfile": "Profile 0", "videoBitDepth": 8, "videoRange": "SDR", "width": 640, "height": 360, "fps": 25, "audioCodec": "opus", "audioChannels": 1, "audioTracks": [{"index": 1, "codec": "opus", "language": null, "channels": 1, "channelLayout": "mono", "title": null, "isDefault": false, "languageName": null}], "embeddedSubtitles": [], "externalSubtitles": [], "probeError": null}, "subtitles": [], "onlineSubtitles": false};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
      if (url === '/api/movies/3') return json(MOVIE);
      if (url === '/api/media/3/playback') return json(PLAYBACK);
      if (url === '/api/account/preferences') return json({ audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' });
      return json({});
    }),
  );
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (frameRequestDescriptor) Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', frameRequestDescriptor);
  else Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
  if (frameCancelDescriptor) Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', frameCancelDescriptor);
  else Reflect.deleteProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback');
  latestFrame = null;
});

/** What the browser reports about the video element, changed by the test. */
function fakeVideo(video: HTMLVideoElement) {
  const state = { readyState: 1, paused: false, currentTime: 0 };
  for (const key of Object.keys(state) as Array<keyof typeof state>)
    Object.defineProperty(video, key, { configurable: true, get: () => state[key], set: (v: never) => (state[key] = v) });
  Object.defineProperty(video, 'duration', { configurable: true, get: () => 240 });
  return state;
}

function renderPlayer() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Player kind="movie" id={3} search="?t=0" mini={false} onMinimize={() => undefined} onRestore={() => undefined} onClose={() => undefined} onPlayItem={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const spinnerShown = () => screen.queryAllByLabelText('Loading').length > 0;

describe('the audio track chosen', () => {
  const twoTracks = [
    { index: 1, codec: 'aac', language: 'ita', channels: 2, channelLayout: 'stereo', title: null, isDefault: true, languageName: 'Italiano' },
    { index: 2, codec: 'aac', language: 'eng', channels: 2, channelLayout: 'stereo', title: null, isDefault: false, languageName: 'English' },
  ];
  const playbackBodies: Record<string, unknown>[] = [];
  beforeEach(() => {
    playbackBodies.length = 0;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = { ...MOVIE, files: [{ ...MOVIE.files[0], audioTracks: twoTracks }] };
      if (url === '/api/media/3/playback') {
        playbackBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        body = { ...PLAYBACK, file: { ...PLAYBACK.file, audioTracks: twoTracks } };
      }
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
  });
  afterEach(() => setPrefs({ audioLanguage: '' }));

  it('is remembered, and the next title starts with its language', async () => {
    renderPlayer();
    await vi.waitFor(() => expect(playbackBodies.length).toBeGreaterThan(0));
    expect(playbackBodies[0]!.audioIndex).toBeUndefined();
    fireEvent.click(await screen.findByRole('button', { name: 'Audio' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /English/ }));
    expect(getPrefs().audioLanguage).toBe('eng');
    cleanup();
    // The next title: this browser switches tracks itself (direct play), and picks English over the default.
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video');
      return v;
    });
    fakeVideo(video);
    const list = [{ id: '1', label: '', language: 'ita', enabled: true }, { id: '2', label: '', language: 'eng', enabled: false }];
    Object.defineProperty(video, 'audioTracks', { configurable: true, value: Object.assign([...list], { length: 2 }) });
    fireEvent.loadedMetadata(video);
    expect(list[1]!.enabled).toBe(true);
    expect(list[0]!.enabled).toBe(false);
  });
});

describe('subtitles after seeking', () => {
  it('drops the old stream subtitle and loads shifted cues after a remux seek', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'remux', seek: 'restart', streamUrl: '/api/media/3/remux?audio=1' }, subtitles: [{ key: 'ext-1', kind: 'external', label: 'English', language: 'eng', forced: false, isDefault: true, url: '/api/subtitles/1.vtt' }] };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      if (url.startsWith('/api/media/3/keyframe')) body = { start: 118, seek: 118 };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const oldVideo = await vi.waitFor(() => {
      const video = document.querySelector('video');
      if (!video?.querySelector('track')) throw new Error('no video track');
      return video;
    });
    const oldState = fakeVideo(oldVideo);
    oldState.currentTime = 10;
    const oldTrack = { mode: 'disabled', cues: [{ startTime: 9, endTime: 12, text: 'Subtitle before remux seek' }] };
    Object.defineProperty(oldVideo, 'textTracks', { configurable: true, value: { length: 1, 0: oldTrack } });
    Object.defineProperty(oldVideo.querySelector('track'), 'track', { configurable: true, value: oldTrack });
    fireEvent.loadedMetadata(oldVideo);
    expect(await screen.findByText('Subtitle before remux seek')).toBeTruthy();
    fireEvent.keyDown(window, { key: '5' });
    const newVideo = await vi.waitFor(() => {
      const video = document.querySelector('video');
      if (!video || video === oldVideo) throw new Error('stream has not restarted');
      return video;
    });
    expect(screen.queryByText('Subtitle before remux seek')).toBeNull();
    expect(newVideo.getAttribute('src')).toBe('/api/media/3/remux?audio=1&start=118.000');
    expect(newVideo.querySelector('track')?.getAttribute('src')).toBe('/api/subtitles/1.vtt?delay=0&offset=118.000');
    const state = fakeVideo(newVideo);
    state.currentTime = 2;
    const newTrack = { mode: 'disabled', cues: [{ startTime: 1, endTime: 4, text: 'Subtitle after remux seek' }] };
    Object.defineProperty(newVideo, 'textTracks', { configurable: true, value: { length: 1, 0: newTrack } });
    Object.defineProperty(newVideo.querySelector('track'), 'track', { configurable: true, value: newTrack });
    fireEvent.loadedMetadata(newVideo);
    fireEvent.load(newVideo.querySelector('track')!);
    expect(await screen.findByText('Subtitle after remux seek')).toBeTruthy();
  });

  it('lines the subtitles up again when the server tells where the stream began only after it started', async () => {
    let answer: (() => void) | null = null;
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'remux', seek: 'restart', streamUrl: '/api/media/3/remux?audio=1' }, subtitles: [{ key: 'ext-1', kind: 'external', label: 'English', language: 'eng', forced: false, isDefault: true, url: '/api/subtitles/1.vtt' }] };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      // A slow server: the keyframe (117 s, before the asked 120 s) comes after the player gave up waiting.
      if (url.startsWith('/api/media/3/keyframe')) return new Promise<Response>((resolve) => (answer = () => resolve(Response.json({ start: 117, seek: 120 }))));
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const oldVideo = await vi.waitFor(() => {
      const video = document.querySelector('video');
      if (!video?.querySelector('track')) throw new Error('no video track');
      return video;
    });
    fakeVideo(oldVideo);
    fireEvent.loadedMetadata(oldVideo);
    fireEvent.keyDown(window, { key: '5' });
    const newVideo = await vi.waitFor(
      () => {
        const video = document.querySelector('video');
        if (!video || video === oldVideo) throw new Error('stream has not restarted');
        return video;
      },
      { timeout: 6000 },
    );
    // Started at the asked time; its subtitles are shifted for that.
    expect(newVideo.getAttribute('src')).toBe('/api/media/3/remux?audio=1&start=120.004');
    expect(newVideo.querySelector('track')?.getAttribute('src')).toBe('/api/subtitles/1.vtt?delay=0&offset=120.004');
    const state = fakeVideo(newVideo);
    // A line at 121–124 s in the file (1–4 s in the shifted file).
    const track = { mode: 'disabled', cues: [{ startTime: 1, endTime: 4, text: 'Line at two minutes one' }] };
    Object.defineProperty(newVideo, 'textTracks', { configurable: true, value: { length: 1, 0: track } });
    Object.defineProperty(newVideo.querySelector('track'), 'track', { configurable: true, value: track });
    fireEvent.loadedMetadata(newVideo);
    fireEvent.load(newVideo.querySelector('track')!);
    // 2 s into the stream is really 119 s in the file: before the server answered this showed too early.
    state.currentTime = 2;
    expect(await screen.findByText('Line at two minutes one')).toBeTruthy();
    await act(async () => answer!());
    await vi.waitFor(() => expect(screen.queryByText('Line at two minutes one')).toBeNull());
    // At 122 s in the file (5 s into the stream) it shows, and the subtitle file was not loaded again.
    state.currentTime = 5;
    expect(await screen.findByText('Line at two minutes one')).toBeTruthy();
    expect(newVideo.querySelector('track')?.getAttribute('src')).toBe('/api/subtitles/1.vtt?delay=0&offset=120.004');
    expect(document.querySelector('video')).toBe(newVideo);
  }, 15000);

  it('keeps the last picture on screen while a remux stream restarts, instead of the artwork', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = { ...MOVIE, backdropPath: '/backdrop.jpg' };
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'remux', seek: 'restart', streamUrl: '/api/media/3/remux?audio=1' } };
      if (url.startsWith('/api/media/3/keyframe')) body = { start: 118, seek: 118 };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const drawImage = vi.fn();
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    try {
      renderPlayer();
      const oldVideo = await vi.waitFor(() => document.querySelector('video') ?? Promise.reject(new Error('no video')));
      // Before the first picture the artwork is shown.
      expect(oldVideo.getAttribute('poster')).toBeTruthy();
      const state = fakeVideo(oldVideo);
      state.readyState = 4;
      Object.defineProperty(oldVideo, 'videoWidth', { configurable: true, get: () => 1920 });
      Object.defineProperty(oldVideo, 'videoHeight', { configurable: true, get: () => 800 });
      fireEvent.loadedMetadata(oldVideo);
      fireEvent.loadedData(oldVideo);
      const canvas = document.querySelector('canvas')!;
      expect(canvas.classList.contains('hidden')).toBe(true);
      fireEvent.keyDown(window, { key: '5' });
      const newVideo = await vi.waitFor(() => {
        const video = document.querySelector('video');
        if (!video || video === oldVideo) throw new Error('stream has not restarted');
        return video;
      });
      // The old picture was drawn, full size, and covers the new stream until it shows a frame.
      expect(drawImage).toHaveBeenCalledWith(oldVideo, 0, 0);
      expect([canvas.width, canvas.height]).toEqual([1920, 800]);
      expect(canvas.classList.contains('hidden')).toBe(false);
      // The bars beside a wide picture are black, and the new stream has no artwork behind them.
      expect(canvas.classList.contains('bg-black')).toBe(true);
      expect(oldVideo.getAttribute('poster')).toBeNull();
      expect(newVideo.getAttribute('poster')).toBeNull();
      fireEvent.loadedData(newVideo);
      await vi.waitFor(() => expect(canvas.classList.contains('hidden')).toBe(true));
    } finally {
      getContext.mockRestore();
    }
  });

  it('asks where the optimized copy starts after a seek, not the original file', async () => {
    const keyframes: string[] = [];
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'remux', seek: 'restart', streamUrl: '/api/media/3/remux?audio=1&optimized=7', optimized: { id: 7 } } };
      if (url.startsWith('/api/media/3/keyframe')) {
        keyframes.push(url);
        body = { start: 118, seek: 118 };
      }
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video');
      return v;
    });
    fakeVideo(video);
    fireEvent.loadedMetadata(video);
    fireEvent.keyDown(window, { key: '5' });
    await vi.waitFor(() => expect(keyframes).toHaveLength(1));
    expect(keyframes[0]).toBe('/api/media/3/keyframe?t=120.004&optimized=7');
  });

  it('says a chosen subtitle is loading until it is in, and says so when it could not be loaded', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback')
        body = {
          ...PLAYBACK,
          subtitles: [
            { key: 'ext-1', kind: 'external', label: 'English', language: 'eng', forced: false, isDefault: true, url: '/api/subtitles/1.vtt' },
            { key: 'ext-2', kind: 'external', label: 'Dutch', language: 'nld', forced: false, isDefault: false, url: '/api/subtitles/2.vtt' },
          ],
        };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const element = document.querySelector('video');
      if (element?.querySelectorAll('track').length !== 2) throw new Error('subtitle tracks not mounted');
      return element;
    });
    fakeVideo(video);
    const [english, dutch] = Array.from(video.querySelectorAll('track'));
    const tracks = { length: 2, 0: { mode: 'disabled', cues: [] }, 1: { mode: 'disabled', cues: [] } };
    Object.defineProperty(video, 'textTracks', { configurable: true, value: tracks });
    Object.defineProperty(english, 'track', { configurable: true, value: tracks[0] });
    Object.defineProperty(dutch, 'track', { configurable: true, value: tracks[1] });
    fireEvent.loadedMetadata(video);
    // Chosen from the preferences, not in yet: after a moment the player says it is loading.
    expect(await screen.findByText('Loading subtitle…', undefined, { timeout: 2000 })).toBeTruthy();
    fireEvent.load(english!);
    await vi.waitFor(() => expect(screen.queryByText('Loading subtitle…')).toBeNull());
    // Another one that fails to load: the player says so.
    fireEvent.keyDown(window, { key: 'c' });
    await vi.waitFor(() => expect(tracks[1].mode).toBe('hidden'));
    fireEvent.error(dutch!);
    expect(await screen.findByText(/The subtitle could not be loaded/)).toBeTruthy();
    // Back to the one that loaded: no message.
    fireEvent.keyDown(window, { key: 'c' });
    fireEvent.keyDown(window, { key: 'c' });
    await vi.waitFor(() => expect(tracks[0].mode).toBe('hidden'));
    expect(screen.queryByText(/The subtitle could not be loaded/)).toBeNull();
    expect(screen.queryByText('Loading subtitle…')).toBeNull();
  });

  it('starts a fetched subtitle at its saved sync correction and saves a new one', async () => {
    const saved: unknown[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, subtitles: [{ key: 'onl-7', kind: 'online', label: 'Release.21', language: 'eng', forced: false, isDefault: false, url: '/api/online-subtitles/7.vtt', delay: 1.5 }] };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      if (url === '/api/online-subtitles/7/delay') {
        saved.push({ method: init?.method, body: JSON.parse(String(init?.body)) });
        body = JSON.parse(String(init?.body));
      }
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const element = document.querySelector('video');
      if (!element?.querySelector('track')) throw new Error('subtitle track not mounted');
      return element;
    });
    fakeVideo(video);
    const element = video.querySelector('track')!;
    // The player shifts it itself, so it asks for the file without the saved correction in it.
    expect(element.getAttribute('src')).toBe('/api/online-subtitles/7.vtt?delay=0');
    const tracks = { length: 1, 0: { mode: 'disabled', cues: [] } };
    Object.defineProperty(video, 'textTracks', { configurable: true, value: tracks });
    Object.defineProperty(element, 'track', { configurable: true, value: tracks[0] });
    fireEvent.loadedMetadata(video);
    await vi.waitFor(() => expect(tracks[0].mode).toBe('hidden'));
    fireEvent.click(await screen.findByRole('button', { name: 'Subtitles' }));
    expect(await screen.findByText('+1.5 s')).toBeTruthy();
    // One step later: saved with the subtitle a moment after the last step.
    fireEvent.click(screen.getByRole('button', { name: 'Sync up' }));
    expect(screen.getByText('+2.0 s')).toBeTruthy();
    await vi.waitFor(() => expect(saved).toEqual([{ method: 'PUT', body: { delay: 2 } }]), { timeout: 2000 });
  });

  it('does the same for a subtitle that came with the file, saving where the server says', async () => {
    const saved: unknown[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, subtitles: [{ key: 'ext-4', kind: 'external', label: 'English', language: 'eng', forced: false, isDefault: false, url: '/api/subtitles/4.vtt', delay: -1, delayUrl: '/api/media/3/subtitles/ext-4/delay' }] };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      if (url === '/api/media/3/subtitles/ext-4/delay') {
        saved.push({ method: init?.method, body: JSON.parse(String(init?.body)) });
        body = JSON.parse(String(init?.body));
      }
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const element = document.querySelector('video');
      if (!element?.querySelector('track')) throw new Error('subtitle track not mounted');
      return element;
    });
    fakeVideo(video);
    const element = video.querySelector('track')!;
    expect(element.getAttribute('src')).toBe('/api/subtitles/4.vtt?delay=0');
    const tracks = { length: 1, 0: { mode: 'disabled', cues: [] } };
    Object.defineProperty(video, 'textTracks', { configurable: true, value: tracks });
    Object.defineProperty(element, 'track', { configurable: true, value: tracks[0] });
    fireEvent.loadedMetadata(video);
    await vi.waitFor(() => expect(tracks[0].mode).toBe('hidden'));
    fireEvent.click(await screen.findByRole('button', { name: 'Subtitles' }));
    expect(await screen.findByText('-1.0 s')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sync up' }));
    await vi.waitFor(() => expect(saved).toEqual([{ method: 'PUT', body: { delay: -0.5 } }]), { timeout: 2000 });
  });

  it('reattaches the chosen subtitle when its text track becomes available after video metadata', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = { ...PLAYBACK, subtitles: [{ key: 'ext-1', kind: 'external', label: 'English', language: 'eng', forced: false, isDefault: true, url: '/api/subtitles/1.vtt' }] };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: 'eng', subtitleFallback: '', subtitleMode: 'always' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const element = document.querySelector('video');
      if (!element?.querySelector('track')) throw new Error('subtitle track not mounted');
      return element;
    });
    const state = fakeVideo(video);
    const tracks = { length: 0 };
    Object.defineProperty(video, 'textTracks', { configurable: true, value: tracks });
    fireEvent.loadedMetadata(video);
    state.currentTime = 30;
    fireEvent.seeked(video);
    const track = { mode: 'disabled', cues: [{ startTime: 29, endTime: 32, text: 'Subtitle at the new position' }] };
    const native = { mode: 'showing', cues: [{ startTime: 29, endTime: 32, text: 'Wrong native caption' }] };
    Object.assign(tracks, { length: 2, 0: native, 1: track });
    Object.defineProperty(video.querySelector('track'), 'track', { configurable: true, value: track });
    fireEvent.load(video.querySelector('track')!);
    expect(await screen.findByText('Subtitle at the new position')).toBeTruthy();
    expect(track.mode).toBe('hidden');
    expect(native.mode).toBe('disabled');
    expect(screen.queryByText('Wrong native caption')).toBeNull();
    act(() => { track.cues.push({ startTime: 59, endTime: 62, text: 'Subtitle further ahead' }); });
    fireEvent.seeking(video);
    expect(screen.queryByText('Subtitle at the new position')).toBeNull();
    state.currentTime = 60;
    fireEvent.seeked(video);
    expect(await screen.findByText('Subtitle further ahead')).toBeTruthy();
    state.currentTime = 30;
    fireEvent.seeking(video);
    fireEvent.seeked(video);
    expect(await screen.findByText('Subtitle at the new position')).toBeTruthy();
  });
});

describe('the quality chosen', () => {
  afterEach(() => setPrefs({ quality: 'auto' }));

  it('restarts at the same place with the note, and is remembered on this browser', async () => {
    setPrefs({ quality: 'auto' });
    const asked: Record<string, unknown>[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') {
        const sent = JSON.parse(String(init?.body ?? '{}')) as { quality?: string };
        asked.push(sent);
        // As the server does: 720p is converted (a live stream that restarts to seek).
        body =
          sent.quality === '720p'
            ? { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'transcode', seek: 'restart', streamUrl: '/api/media/3/remux?audio=1&vt=1&h=720', mode: 'transcode' }, quality: { choice: '720p', applied: '720p', limited: false } }
            : { ...PLAYBACK, quality: { choice: 'auto', applied: 'original', limited: false } };
      }
      if (url.startsWith('/api/media/3/keyframe')) body = { start: 48, seek: 50 };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    state.readyState = 4;
    fireEvent.loadedMetadata(video);
    fireEvent.canPlay(video);
    expect(asked[0]!.quality).toBe('auto');
    state.currentTime = 50;
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    pause.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Playback settings' }));
    // Automatic says what it came down to.
    const group = await screen.findByRole('radiogroup', { name: 'Quality · Automatic (Original)' });
    fireEvent.click(Array.from(group.querySelectorAll('[role="radio"]')).find((b) => b.textContent === '720p')!);
    expect(pause).toHaveBeenCalled();
    expect(await screen.findByText('Changing quality…')).toBeTruthy();
    await vi.waitFor(() => expect(asked.at(-1)!.quality).toBe('720p'));
    expect(getPrefs().quality).toBe('720p');
    // The new stream starts where the viewer was.
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).startsWith('/api/media/3/keyframe?t=50'))).toBe(true));
    const next = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v || v === video || !v.getAttribute('src')?.includes('h=720')) throw new Error('no new video yet');
      return v;
    });
    expect(next.getAttribute('src')).toContain('start=50');
    fakeVideo(next).readyState = 4;
    fireEvent.loadStart(next);
    fireEvent.canPlay(next);
    await vi.waitFor(() => expect(screen.queryByText('Changing quality…')).toBeNull());
    // The next title on this browser asks for the same quality.
    cleanup();
    asked.length = 0;
    renderPlayer();
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
    expect(asked[0]!.quality).toBe('720p');
  });

  it('keeps the place in the film when the quality is changed again before the new stream plays', async () => {
    setPrefs({ quality: 'auto' });
    const saved: number[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/progress' && init?.method === 'POST') saved.push((JSON.parse(String(init.body)) as { positionSec: number }).positionSec);
      if (url === '/api/media/3/playback') {
        const sent = JSON.parse(String(init?.body ?? '{}')) as { quality?: string };
        const h = sent.quality === '720p' ? 720 : sent.quality === '480p' ? 480 : null;
        body = h
          ? { ...PLAYBACK, decision: { ...PLAYBACK.decision, engine: 'transcode', seek: 'restart', streamUrl: `/api/media/3/remux?audio=1&vt=1&h=${h}`, mode: 'transcode' }, quality: { choice: sent.quality, applied: sent.quality, limited: false } }
          : { ...PLAYBACK, quality: { choice: sent.quality ?? 'auto', applied: 'original', limited: false } };
      }
      // The keyframe right where asked: the stream starts exactly there.
      if (url.startsWith('/api/media/3/keyframe')) {
        const at = Number(new URL(url, 'http://x').searchParams.get('t'));
        body = { start: at, seek: at };
      }
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    state.readyState = 4;
    fireEvent.loadedMetadata(video);
    fireEvent.canPlay(video);
    state.currentTime = 50;
    const pick = async (name: string) => {
      if (!screen.queryByRole('radiogroup', { name: /^Quality/ })) fireEvent.click(screen.getByRole('button', { name: 'Playback settings' }));
      const group = await screen.findByRole('radiogroup', { name: /^Quality/ });
      fireEvent.click(Array.from(group.querySelectorAll('[role="radio"]')).find((b) => b.textContent === name)!);
    };
    const shows = (test: (v: HTMLVideoElement) => boolean) =>
      vi.waitFor(() => {
        const v = document.querySelector('video');
        if (!v || !test(v)) throw new Error('not yet');
        return v;
      });
    await pick('720p');
    await shows((v) => !!v.getAttribute('src')?.includes('h=720'));
    // Back to the original before the converted stream played, and again before that one played:
    // its element still says 0 (it seeks to the place once it has loaded).
    await pick('Original');
    const original = await shows((v) => !!v.getAttribute('src') && !v.getAttribute('src')!.includes('h=720'));
    fakeVideo(original);
    fireEvent.pause(original);
    await pick('480p');
    const last = await shows((v) => !!v.getAttribute('src')?.includes('h=480'));
    expect(last.getAttribute('src')).toContain('start=50');
    expect(saved).toEqual(saved.filter((at) => at >= 50));
  });
});

describe('the loading spinner of the player', () => {
  it('stops and says so while other voices load, until the new stream plays', async () => {
    setPrefs({ boostVoices: false, levelVolume: false });
    // As the server does: other voices are another stream (the sound converted).
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') {
        const voices = (JSON.parse(String(init?.body ?? '{}')) as { boostVoices?: boolean }).boostVoices;
        body = voices ? { ...PLAYBACK, decision: { ...PLAYBACK.decision, streamUrl: '/api/media/3/stream?voice=1' } } : PLAYBACK;
      }
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    state.readyState = 4;
    fireEvent.loadedMetadata(video);
    fireEvent.canPlay(video);
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    pause.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: 'Audio' }));
    const voices = await screen.findByRole('radiogroup', { name: 'Voices' });
    fireEvent.click(Array.from(voices.querySelectorAll('[role="radio"]')).find((b) => b.textContent === 'Voices')!);
    // The old sound does not play on: the player stops where it was and says what it does.
    expect(pause).toHaveBeenCalled();
    expect(await screen.findByText('Changing voices…')).toBeTruthy();
    // The old stream saying it can play does not end it; only the new one, once it has begun loading.
    fireEvent.canPlay(video);
    expect(screen.queryByText('Changing voices…')).toBeTruthy();
    // The new stream is a new video element.
    const next = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v || v === video) throw new Error('no new video yet');
      return v;
    });
    fakeVideo(next).readyState = 4;
    fireEvent.loadStart(next);
    fireEvent.canPlay(next);
    await vi.waitFor(() => expect(screen.queryByText('Changing voices…')).toBeNull());
  });

  it('plays on when the change needs no new stream', async () => {
    setPrefs({ boostVoices: false, levelVolume: false });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    state.readyState = 4;
    fireEvent.loadedMetadata(video);
    fireEvent.canPlay(video);
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    fireEvent.click(await screen.findByRole('button', { name: 'Audio' }));
    const voices = await screen.findByRole('radiogroup', { name: 'Voices' });
    vi.mocked(HTMLMediaElement.prototype.pause).mockImplementation(() => {
      state.paused = true;
    });
    play.mockClear();
    fireEvent.click(Array.from(voices.querySelectorAll('[role="radio"]')).find((b) => b.textContent === 'Voices')!);
    // The server answers with the same stream: nothing to wait for.
    await vi.waitFor(() => expect(screen.queryByText('Changing voices…')).toBeNull());
    expect(play).toHaveBeenCalled();
  });

  it('goes away once the picture moves, also when the browser never reports "playing" again', async () => {
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    // A stall: the browser reports "waiting" and has nothing to play for a moment.
    state.readyState = 2;
    fireEvent.waiting(video);
    await vi.waitFor(() => expect(spinnerShown()).toBe(true));
    // It plays on (data there, time moving) without a "playing", "canplay" or "timeupdate" event.
    state.readyState = 4;
    await act(async () => {
      state.currentTime = 1;
      await new Promise((r) => setTimeout(r, 600));
      state.currentTime = 2;
      await new Promise((r) => setTimeout(r, 600));
    });
    expect(spinnerShown()).toBe(false);
  });

  it('stays while the video really waits for data', async () => {
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    state.readyState = 2;
    fireEvent.waiting(video);
    await act(() => new Promise((r) => setTimeout(r, 1200)));
    expect(spinnerShown()).toBe(true);
  });

  it('ignores a "waiting" while there is enough to play on', async () => {
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    state.readyState = 4;
    fireEvent.playing(video);
    await vi.waitFor(() => expect(spinnerShown()).toBe(false));
    fireEvent.waiting(video);
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(spinnerShown()).toBe(false);
  });

  it('never covers a video that plays, even while the browser keeps reporting "waiting"', async () => {
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    // A live stream with a thin buffer: "waiting" again and again, little data ahead, yet it plays on.
    state.readyState = 2;
    await act(async () => {
      for (let i = 1; i <= 8; i++) {
        state.currentTime = i * 0.25;
        fireEvent.waiting(video);
        await new Promise((r) => setTimeout(r, 250));
      }
    });
    expect(spinnerShown()).toBe(false);
    // It really stops: the spinner comes back after a moment.
    fireEvent.waiting(video);
    await act(() => new Promise((r) => setTimeout(r, 2000)));
    expect(spinnerShown()).toBe(true);
  });

  it('clears loading from rendered frames even when currentTime stalls, after closing and reopening', async () => {
    let id = 0;
    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
      configurable: true,
      value: (callback: (now: number, metadata: unknown) => void) => {
        latestFrame = callback;
        return ++id;
      },
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', { configurable: true, value: () => undefined });

    for (let cycle = 0; cycle < 2; cycle++) {
      const mounted = renderPlayer();
      const video = await vi.waitFor(() => {
        const v = document.querySelector('video');
        if (!v) throw new Error('no video yet');
        return v;
      });
      const state = fakeVideo(video);
      fireEvent.loadedMetadata(video);
      state.readyState = 2;
      fireEvent.waiting(video);
      await vi.waitFor(() => expect(spinnerShown()).toBe(true));
      expect(latestFrame).toBeTypeOf('function');
      await act(async () => latestFrame?.(performance.now(), { mediaTime: 1 }));
      expect(state.currentTime).toBe(0);
      expect(spinnerShown()).toBe(false);
      mounted.unmount();
    }
  });
});

describe('reporting a wrong intro or credits', () => {
  const EPISODE = { id: 7, showId: 2, showTitle: 'Test Show', seasonNumber: 1, episodeNumber: 2, title: 'Two', stillPath: null, showBackdropPath: null, showPosterPath: null, files: MOVIE.files, progress: null, next: null, previous: null, segments: { fileId: 3, recap: null, intro: { start: 10, end: 40 }, credits: null, postCredits: null, manual: false } };

  function renderEpisode() {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
      if (url === '/api/episodes/7') return json(EPISODE);
      if (url === '/api/media/3/playback') return json(PLAYBACK);
      if (url === '/api/account/preferences') return json({ audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' });
      return json({});
    });
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Player kind="episode" id={7} search="?t=0" mini={false} onMinimize={() => undefined} onRestore={() => undefined} onClose={() => undefined} onPlayItem={() => undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('is offered in the settings of an episode and opens the report window', async () => {
    renderEpisode();
    fireEvent.click(await screen.findByRole('button', { name: 'Playback settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Intro or credits wrong?' }));
    expect(await screen.findByRole('dialog', { name: 'Intro or credits wrong?' })).toBeTruthy();
    // The intro was found for this file, so its times can be reported.
    expect(screen.getByRole('radio', { name: 'Starts too late' })).toBeTruthy();
  });

  it('is not offered for a film', async () => {
    renderPlayer();
    fireEvent.click(await screen.findByRole('button', { name: 'Playback settings' }));
    await screen.findByText('Keyboard shortcuts');
    expect(screen.queryByRole('button', { name: 'Intro or credits wrong?' })).toBeNull();
  });
});

describe('a player left paused', () => {
  const saves: number[] = [];
  beforeEach(() => {
    saves.length = 0;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = PLAYBACK;
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      if (url === '/api/progress' && init?.method === 'POST') saves.push((JSON.parse(String(init.body)) as { positionSec: number }).positionSec);
      // Meanwhile watched on to 3:00 on another device.
      if (url === '/api/progress' && (init?.method ?? 'GET') === 'GET') body = [{ movieId: 3, episodeId: null, positionSec: 180, completed: false }];
      return new Response(JSON.stringify(body), { status: 200 });
    });
  });
  const started = async () => {
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    state.currentTime = 100;
    state.paused = true;
    fireEvent.pause(video);
    await vi.waitFor(() => expect(saves).toEqual([100]));
    return { video, state };
  };

  it('does not save its old spot again when it closes', async () => {
    await started();
    cleanup();
    await new Promise((r) => setTimeout(r, 20));
    expect(saves).toEqual([100]);
  });

  it('continues where it was watched elsewhere after a long pause', async () => {
    const { video, state } = await started();
    const later = Date.now() + 3 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    state.paused = false;
    fireEvent.play(video);
    await vi.waitFor(() => expect(state.currentTime).toBe(180));
    expect(saves).toEqual([100]);
  });
});

describe('preview pictures on the seek bar', () => {
  it('show the picture at the time pointed at, above the bar', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = MOVIE;
      if (url === '/api/media/3/playback') body = PLAYBACK;
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      if (url === '/api/media/3/thumbnails') body = { ready: true, interval: 10, width: 240, height: 136, columns: 10, rows: 10, count: 25, sheets: 1, urls: ['/api/media/3/thumbnails/0.jpg?v=1-1'] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    renderPlayer();
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video');
      return v;
    });
    fakeVideo(video);
    fireEvent.loadedMetadata(video);
    const bar = screen.getByRole('slider', { name: 'Seek' }).parentElement!;
    bar.getBoundingClientRect = () => ({ left: 0, width: 1000, top: 0, height: 20, right: 1000, bottom: 20, x: 0, y: 0, toJSON: () => ({}) });
    // 600 px of 1000 on a film of 240 s: 144 s, picture 14 (row 1, column 4).
    fireEvent.pointerMove(bar, { clientX: 600 });
    const picture = (await screen.findByTestId('seek-preview-picture')) as HTMLElement;
    expect(picture.style.backgroundImage).toContain('/api/media/3/thumbnails/0.jpg?v=1-1');
    // Shown 192 wide: a scale of 0.8.
    expect(picture.style.backgroundPosition).toBe('-768px -108.8px');
    expect(screen.getByTestId('seek-preview').textContent).toContain('2:24');
    fireEvent.pointerLeave(bar);
    expect(screen.queryByTestId('seek-preview')).toBeNull();
  });
});

describe('the end of a movie', () => {
  const SUGGESTED = { id: 9, title: 'Dune', year: 2021, runtime: 155, overview: 'A boy and a desert planet.', backdropPath: null, posterPath: null, reason: 'similar' };
  beforeEach(() => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = { ...MOVIE, segments: { fileId: 3, recap: null, intro: null, credits: { start: 200, end: 240 }, postCredits: null, manual: false } };
      if (url === '/api/media/3/playback') body = PLAYBACK;
      if (url === '/api/movies/3/suggestion') body = { suggestion: SUGGESTED };
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      return new Response(JSON.stringify(body), { status: 200 });
    });
  });

  function renderWith(handlers: { onPlayItem?: (kind: string, id: number) => void; onClose?: () => void }) {
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Player kind="movie" id={3} search="?t=0" mini={false} onMinimize={() => undefined} onRestore={() => undefined} onClose={handlers.onClose ?? (() => undefined)} onPlayItem={handlers.onPlayItem ?? (() => undefined)} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  async function playing() {
    const video = await vi.waitFor(() => {
      const v = document.querySelector('video');
      if (!v) throw new Error('no video');
      return v;
    });
    const state = fakeVideo(video);
    fireEvent.loadedMetadata(video);
    fireEvent.play(video);
    return { video, state };
  }

  it('shows "Watch this too" when the credits begin, and plays the suggested movie', async () => {
    const onPlayItem = vi.fn();
    renderWith({ onPlayItem });
    const { video, state } = await playing();
    state.currentTime = 150;
    fireEvent.timeUpdate(video);
    expect(screen.queryByRole('dialog', { name: 'Watch this too' })).toBeNull();
    state.currentTime = 205;
    fireEvent.timeUpdate(video);
    const card = await screen.findByRole('dialog', { name: 'Watch this too' });
    expect(await vi.waitFor(() => (card.textContent?.includes('Dune') ? card : Promise.reject(new Error('no title'))))).toBeTruthy();
    expect(card.textContent).toContain('2021');
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onPlayItem).toHaveBeenCalledWith('movie', 9);
  });

  it('brings the credits back full size with Watch credits, and closes the player at the end', async () => {
    const onClose = vi.fn();
    renderWith({ onClose });
    const { video, state } = await playing();
    state.currentTime = 205;
    fireEvent.timeUpdate(video);
    fireEvent.click(await screen.findByRole('button', { name: 'Watch credits' }));
    expect(screen.queryByRole('dialog', { name: 'Watch this too' })).toBeNull();
    state.currentTime = 240;
    fireEvent.ended(video);
    expect(onClose).toHaveBeenCalled();
  });
});
