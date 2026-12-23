import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Player from './Player';
import { isDolby, withoutDolby } from '../lib/codecs';

// Real responses of a server for a small test film. (A file of its own: what a browser plays is asked once.)
const MOVIE = {"id": 3, "type": "movie", "title": "Test Film", "overview": null, "tagline": null, "originalTitle": null, "year": 2019, "runtime": 4, "releaseDate": null, "rating": null, "voteCount": null, "director": null, "posterPath": null, "backdropPath": null, "tmdbId": null, "imdbId": null, "libraryName": "Films", "match": {"status": "pending", "confidence": null, "parsedTitle": "Direct Film", "parsedYear": 2019}, "genres": [], "cast": [], "crew": [], "files": [{"id": 3, "fileName": "Direct Film (2019).webm", "size": 16314646, "container": "webm", "durationSec": 240.008, "bitrate": 543803, "videoCodec": "vp9", "videoProfile": "Profile 0", "videoBitDepth": 8, "videoRange": "SDR", "width": 640, "height": 360, "fps": 25, "audioCodec": "opus", "audioChannels": 1, "audioTracks": [{"index": 1, "codec": "opus", "language": null, "channels": 1, "channelLayout": "mono", "title": null, "isDefault": false, "languageName": null}], "embeddedSubtitles": [], "externalSubtitles": [], "probeError": null}], "progress": {"positionSec": 13, "durationSec": 240, "completed": false, "updatedAt": 1790789255532}, "favorite": false, "watchlist": false, "collections": [], "replacements": []};
const PLAYBACK = {"decision": {"engine": "direct", "streamUrl": "/api/media/3/stream", "compatible": true, "reasons": [], "seek": "range", "audioIndex": 1, "note": null, "durationSec": 240.008, "mode": "direct"}, "analysis": {"mode": "direct", "browser": null, "video": {"codec": "vp9", "label": "VP9", "width": 640, "height": 360, "bitDepth": 8, "range": "SDR", "action": "direct"}, "audio": {"codec": "opus", "label": "Opus", "channels": 1, "action": "direct", "target": null}, "container": {"name": "webm", "action": "direct"}, "bitrate": 543803, "problems": [], "warnings": [], "transcodeRequired": false, "serverTranscoding": false, "serverLoad": "none", "device": null, "confidence": "reported", "components": {"video": {"status": "ok", "note": "Plays as-is"}, "audio": {"status": "ok", "note": "Plays as-is"}, "container": {"status": "ok", "note": "Supported"}}, "summary": ["No server-side conversion required."], "subtitles": {"text": [], "image": []}}, "file": {"id": 3, "fileName": "Direct Film (2019).webm", "size": 16314646, "container": "webm", "durationSec": 240.008, "bitrate": 543803, "videoCodec": "vp9", "videoProfile": "Profile 0", "videoBitDepth": 8, "videoRange": "SDR", "width": 640, "height": 360, "fps": 25, "audioCodec": "opus", "audioChannels": 1, "audioTracks": [{"index": 1, "codec": "opus", "language": null, "channels": 1, "channelLayout": "mono", "title": null, "isDefault": false, "languageName": null}], "embeddedSubtitles": [], "externalSubtitles": [], "probeError": null}, "subtitles": [], "onlineSubtitles": false};
const DOLBY = [{ index: 1, codec: 'eac3', language: 'eng', channels: 6, channelLayout: '5.1', title: null, isDefault: true, languageName: 'English' }];
const asked: { audioCodecs: string[] }[] = [];

beforeEach(() => {
  asked.length = 0;
  // A browser that says it plays Dolby (Safari, Edge with Dolby in Windows).
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      let body: unknown = {};
      if (url === '/api/movies/3') body = { ...MOVIE, files: [{ ...MOVIE.files[0], audioTracks: DOLBY }] };
      if (url === '/api/media/3/playback') {
        const sent = JSON.parse(String(init?.body ?? '{}')) as { audioCodecs: string[] };
        asked.push(sent);
        // As the server does: copied for a browser that plays it, else converted.
        const copy = sent.audioCodecs.includes('eac3');
        body = {
          ...PLAYBACK,
          decision: { ...PLAYBACK.decision, engine: 'remux', seek: 'restart', streamUrl: `/api/media/3/remux?audio=1${copy ? '&copy=1' : '&ch=2'}`, mode: 'remux' },
          analysis: { ...PLAYBACK.analysis, mode: 'remux', audio: { codec: 'eac3', label: 'Dolby Digital Plus (E-AC3)', channels: 6, action: copy ? 'copy' : 'convert', target: copy ? null : 'AAC stereo' } },
          file: { ...PLAYBACK.file, audioTracks: DOLBY },
        };
      }
      if (url === '/api/account/preferences') body = { audioLanguage: '', subtitleLanguage: '', subtitleFallback: '', subtitleMode: 'remember' };
      if (url.startsWith('/api/media/3/keyframe')) body = { start: 0, seek: 0 };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const videoWith = (part: string) =>
  vi.waitFor(() => {
    const video = document.querySelector('video');
    if (!video?.getAttribute('src')?.includes(part)) throw new Error(`no ${part} yet`);
    return video;
  });
const fail = (video: HTMLVideoElement) => {
  Object.defineProperty(video, 'error', { configurable: true, value: { code: 4 } });
  fireEvent.error(video);
};

describe('the original Dolby track in a browser', () => {
  it('is asked for converted, once, when it does not play after all', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Player kind="movie" id={3} search="?t=0" mini={false} onMinimize={() => undefined} onRestore={() => undefined} onClose={() => undefined} onPlayItem={() => undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fail(await videoWith('copy=1'));
    const converted = await videoWith('ch=2');
    expect(asked.map((a) => a.audioCodecs.includes('eac3'))).toEqual([true, false]);
    // The rest of what the browser plays is still reported.
    expect(asked[1]!.audioCodecs).toEqual(asked[0]!.audioCodecs.filter((c) => !isDolby(c)));
    // That one failing too is a real problem: no further tries.
    fail(converted);
    await new Promise((r) => setTimeout(r, 50));
    expect(asked).toHaveLength(2);
  });

  it('is only left out when it failed', () => {
    const caps = { containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac', 'ac3', 'eac3'], tenBitCodecs: [], hdr: false };
    expect(withoutDolby(caps, false)).toEqual(caps);
    expect(withoutDolby(caps).audioCodecs).toEqual(['aac']);
  });
});
