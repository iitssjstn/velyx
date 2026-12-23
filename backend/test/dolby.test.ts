import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addLibrary, createTestEnv, fakeProbe, setupAdmin, touch, type TestEnv } from './helpers.js';
import { mediaFiles } from '../src/db/schema.js';
import { DirectPlayEngine } from '../src/playback/direct-play.js';
import { PlaybackRegistry, type MediaFileRow } from '../src/playback/engine.js';
import { HlsSessions, gridLayout, type HlsSource } from '../src/playback/hls.js';
import { RemuxEngine, parseRemuxQuery, remuxArgs, type RemuxPlan } from '../src/playback/remux.js';
import { encodeArgs } from '../src/playback/transcode.js';

const TV = { containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac', 'mp3', 'ac3', 'eac3'] };
const PLAIN = { ...TV, audioCodecs: ['aac', 'mp3'] };

const file = (codec: string, channels = 6) =>
  ({
    id: 5, container: 'mkv', videoCodec: 'h264', audioCodec: codec, durationSec: 5400,
    audioTracks: [{ index: 1, codec, language: 'eng', channels, channelLayout: null, title: null, isDefault: true }],
  }) as unknown as MediaFileRow;

function registry() {
  const r = new PlaybackRegistry();
  r.register(new DirectPlayEngine());
  r.register(new RemuxEngine('ffmpeg'));
  return r;
}

describe('Dolby audio', () => {
  it('goes to a device that plays it untouched, whatever Stereo or Surround says', () => {
    for (const codec of ['ac3', 'eac3'])
      for (const audioChannels of ['stereo', 'surround'] as const) {
        const d = registry().decide(file(codec), TV, { audioChannels })!;
        expect(d).toMatchObject({ engine: 'remux', streamUrl: '/api/media/5/remux?audio=1&copy=1', note: null });
      }
  });

  it('is converted as before for a device without Dolby, for other surround formats, and with voices boosted', () => {
    expect(registry().decide(file('eac3'), PLAIN)!.streamUrl).toBe('/api/media/5/remux?audio=1&ch=2');
    expect(registry().decide(file('dts'), { ...TV, audioCodecs: [...TV.audioCodecs, 'dts'] })!.streamUrl).toBe('/api/media/5/remux?audio=1&ch=2');
    expect(registry().decide(file('eac3'), TV, { boostVoices: true })!.streamUrl).toBe('/api/media/5/remux?audio=1&ch=2&voice=1');
    expect(registry().decide(file('eac3'), TV, { passDolby: false })!.streamUrl).toBe('/api/media/5/remux?audio=1&ch=2');
  });

  it('is copied only when the address says so and the track is Dolby', () => {
    expect(parseRemuxQuery(file('eac3'), { audio: '1', copy: '1' })).toMatchObject({ plan: { copyAudio: true, dolby: true } });
    expect(parseRemuxQuery(file('eac3'), { audio: '1' })).toMatchObject({ plan: { copyAudio: false } });
    expect(parseRemuxQuery(file('dts'), { audio: '1', copy: '1' })).toMatchObject({ plan: { copyAudio: false } });
  });
});

describe('Dolby audio in a stream made by FFmpeg', () => {
  let dir: string;
  const sources: Record<string, string> = {};
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-dolby-'));
    // 5.1 with a tone in the rear left speaker only, a keyframe every 2 s and B-frames.
    const eac3 = path.join(dir, 'eac3.mkv');
    ff('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000,pan=5.1|c4=c0', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast', '-bf', '2', '-g', '50', '-keyint_min', '50', '-sc_threshold', '0', '-c:a', 'eac3', '-b:a', '384k', eac3);
    sources.eac3 = eac3;
    for (const [codec, args] of [['ac3', ['-c:a', 'ac3', '-b:a', '448k']], ['aac', ['-c:a', 'aac', '-ac', '2']]] as const) {
      sources[codec] = path.join(dir, `${codec}.mkv`);
      ff('-i', eac3, '-c:v', 'copy', ...args, sources[codec]!);
    }
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const streams = (input: string) =>
    (JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,channels,start_time', '-of', 'json', input]).toString()) as { streams: { codec_type: string; codec_name: string; channels?: number; start_time: string }[] }).streams;
  const of = (input: string, type: string) => streams(input).find((s) => s.codec_type === type)!;

  it('plays from the start and after a seek, with all channels and the same times as other audio', () => {
    for (const start of [0, 7.3]) {
      const made = Object.fromEntries(
        Object.entries(sources).map(([codec, input]) => {
          const plan: RemuxPlan = { audioIndex: 1, copyAudio: true, ...(codec === 'aac' ? {} : { dolby: true }) };
          const out = path.join(dir, `out-${codec}-${start}.mp4`);
          fs.writeFileSync(out, execFileSync('ffmpeg', remuxArgs(input, 'h264', plan, start), { maxBuffer: 64 * 1024 * 1024 }));
          return [codec, out];
        }),
      );
      for (const codec of ['ac3', 'eac3']) {
        expect(of(made[codec]!, 'audio')).toMatchObject({ codec_name: codec, channels: 6 });
        expect(Number(of(made[codec]!, 'video').start_time)).toBeCloseTo(Number(of(made.aac!, 'video').start_time), 1);
        // The whole stream decodes: nothing broken in between.
        expect(spawnSync('ffmpeg', ['-v', 'error', '-i', made[codec]!, '-f', 'null', '-']).stderr.toString()).toBe('');
      }
    }
  });

  it('comes in pieces too, copied and converted video, also after a jump', async () => {
    const sessions = new HlsSessions('ffmpeg', 'ffprobe', path.join(dir, 'cache'));
    const plan: RemuxPlan = { audioIndex: 1, copyAudio: true, dolby: true };
    try {
      const copied = await sessions.layout('1', sources.eac3!, 20, false);
      const cases: HlsSource[] = [
        { key: 'u:copied', input: sources.eac3!, videoCodec: 'h264', plan, layout: copied, encode: null },
        { key: 'u:converted', input: sources.eac3!, videoCodec: 'h264', plan, layout: gridLayout(20), encode: encodeArgs('software') },
      ];
      for (const src of cases) {
        const init = await sessions.init(src);
        for (const n of [0, 3, 4, 1]) {
          const piece = `concat:${init}|${await sessions.segment(src, n)}`;
          expect(of(piece, 'audio')).toMatchObject({ codec_name: 'eac3', channels: 6 });
          expect(Math.abs(Number(of(piece, 'video').start_time) - src.layout.starts[n]!)).toBeLessThan(0.2);
          expect(Math.abs(Number(of(piece, 'audio').start_time) - src.layout.starts[n]!)).toBeLessThan(0.2);
        }
      }
    } finally {
      sessions.stopAll();
    }
  });
});

describe('Dolby audio over the API', () => {
  let env: TestEnv;
  afterEach(async () => env?.cleanup());

  async function setup() {
    const track = (codec: string) => [{ index: 1, codec, language: 'eng', channels: 6, channelLayout: '5.1', title: null, isDefault: true }];
    env = await createTestEnv({
      prober: async (name) =>
        name.includes('Dune')
          ? fakeProbe({ container: 'mkv', videoCodec: 'h264', width: 1920, height: 1080, audioCodec: 'eac3', audioTracks: track('eac3') })
          : fakeProbe({ container: 'mkv', videoCodec: 'h264', audioCodec: 'dts', audioTracks: track('dts') }),
    });
    const admin = await setupAdmin(env.app);
    touch(path.join(env.mediaDir, 'movies', 'Dune (2021).mkv'), 'x'.repeat(4096));
    touch(path.join(env.mediaDir, 'movies', 'Arrival (2016).mkv'), 'y'.repeat(4096));
    await addLibrary(env, admin, 'movies', 'movies');
    const id = (name: string) => env.ctx.db.select().from(mediaFiles).all().find((f) => f.path.includes(name))!.id;
    return { admin, dune: id('Dune'), arrival: id('Arrival') };
  }
  const post = (cookie: string, url: string, payload: object) => env.app.inject({ method: 'POST', url, headers: { cookie }, payload });

  it('offers a Chromecast the untouched track next to the converted one, for the TV to choose', async () => {
    const { admin, dune, arrival } = await setup();
    const cast = (await post(admin, '/api/cast/session', { fileId: dune })).json();
    // What plays anywhere stays the answer; the Dolby stream is an extra the TV may take.
    expect(cast.decision.streamUrl).toBe(`/api/media/${dune}/hls/index.m3u8?audio=1&ch=2`);
    expect(cast.dolby).toEqual({ streamUrl: `/api/media/${dune}/hls/index.m3u8?audio=1&copy=1`, codec: 'eac3' });
    expect((await post(admin, '/api/cast/session', { fileId: arrival })).json().dolby).toBeNull();
    // Voices boosted: the audio has to be converted, so there is nothing to choose.
    await env.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: { cookie: admin }, payload: { audioMode: 'voices' } });
    expect((await post(admin, '/api/cast/session', { fileId: dune })).json().dolby).toBeNull();
  });

  it('gives a device that plays Dolby the original track, and small audio with a smaller size', async () => {
    const { admin, dune } = await setup();
    const play = async (body: object) => (await post(admin, `/api/media/${dune}/playback`, { ...TV, ...body })).json();
    const original = await play({});
    expect(original.decision).toMatchObject({ engine: 'remux', streamUrl: `/api/media/${dune}/remux?audio=1&copy=1` });
    expect(original.analysis.audio).toMatchObject({ action: 'copy', codec: 'eac3', target: null });
    env.ctx.settings.update({ transcoding: { enabled: true, encoder: 'software', maxStreams: null } });
    await env.ctx.transcoding.detect();
    const small = await play({ quality: '720p' });
    expect(small.decision.streamUrl).toContain('audio=1&ch=2');
    expect(small.decision.streamUrl).toContain('h=720');
  });
});
