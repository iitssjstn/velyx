import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PlaybackRegistry, type MediaFileRow } from '../src/playback/engine.js';
import { DirectPlayEngine } from '../src/playback/direct-play.js';
import { RemuxEngine, audioFilters, keyframeAtOrBefore, outputChannels, parseFramemd5Start, planRemux, remuxArgs } from '../src/playback/remux.js';
import { shiftVtt } from '../src/services/subtitles.js';

const CHROME = { containers: ['mp4', 'webm', 'mkv'], videoCodecs: ['h264', 'vp9', 'av1'], audioCodecs: ['aac', 'mp3', 'opus', 'flac'] };

function file(over: Partial<MediaFileRow> = {}): MediaFileRow {
  return {
    id: 5,
    container: 'mkv',
    videoCodec: 'h264',
    audioCodec: 'eac3',
    durationSec: 5400,
    audioTracks: [
      { index: 1, codec: 'eac3', language: 'eng', channels: 6, channelLayout: '5.1', title: null, isDefault: true },
      { index: 2, codec: 'aac', language: 'nld', channels: 2, channelLayout: 'stereo', title: 'Dutch', isDefault: false },
    ],
    ...over,
  } as MediaFileRow;
}

function registry() {
  const r = new PlaybackRegistry();
  r.register(new DirectPlayEngine());
  r.register(new RemuxEngine('ffmpeg'));
  return r;
}

describe('playback decisions', () => {
  it('direct plays files the browser supports', () => {
    const d = registry().decide(file({ audioCodec: 'aac', audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, channelLayout: null, title: null, isDefault: true }] }), CHROME);
    expect(d).toMatchObject({ engine: 'direct', seek: 'range', compatible: true, audioIndex: 1 });
  });

  it('converts unsupported audio (EAC3) while copying the video', () => {
    const d = registry().decide(file(), CHROME)!;
    expect(d).toMatchObject({ engine: 'remux', seek: 'restart', compatible: true, audioIndex: 1, durationSec: 5400, streamUrl: '/api/media/5/remux?audio=1&ch=2' });
    expect(d.note).toContain('EAC3');
  });

  it('switches to another audio track through the remux engine, copying AAC', () => {
    const d = registry().decide(file({ audioCodec: 'aac', audioTracks: [
      { index: 1, codec: 'aac', language: 'eng', channels: 2, channelLayout: null, title: null, isDefault: true },
      { index: 2, codec: 'aac', language: 'nld', channels: 2, channelLayout: null, title: null, isDefault: false },
    ] }), CHROME, { audioIndex: 2 })!;
    expect(d).toMatchObject({ engine: 'remux', audioIndex: 2, streamUrl: '/api/media/5/remux?audio=2&copy=1', note: null });
  });

  it('keeps direct play (with reasons) when the video codec itself is unsupported', () => {
    const d = registry().decide(file({ videoCodec: 'hevc' }), CHROME)!;
    expect(d.engine).toBe('direct');
    expect(d.compatible).toBe(false);
    expect(d.reasons.join(' ')).toContain('HEVC');
  });

  it('remuxes MKV for browsers without Matroska support (Safari)', () => {
    const safari = { containers: ['mp4', 'mov'], videoCodecs: ['h264', 'hevc'], audioCodecs: ['aac', 'ac3', 'eac3'] };
    const d = registry().decide(file({ audioCodec: 'aac', audioTracks: [{ index: 1, codec: 'aac', language: null, channels: 2, channelLayout: null, title: null, isDefault: true }] }), safari)!;
    expect(d).toMatchObject({ engine: 'remux', streamUrl: '/api/media/5/remux?audio=1&copy=1' });
  });

  it('plans no remux for non-copyable video', () => {
    expect(planRemux(file({ videoCodec: 'mpeg2video' }), CHROME)).toBeNull();
    expect(planRemux(file({ videoCodec: 'h264' }), {})).toMatchObject({ audioIndex: 1, copyAudio: false, channels: 2, sourceChannels: 6 });
  });
});

describe('audio options', () => {
  it('keeps 5.1 surround when asked, never upmixes and folds 7.1 into 5.1', () => {
    expect(outputChannels(6, 'surround')).toBe(6);
    expect(outputChannels(8, 'surround')).toBe(6);
    expect(outputChannels(2, 'surround')).toBe(2);
    expect(outputChannels(1, 'surround')).toBe(2);
    expect(outputChannels(6, 'stereo')).toBe(2);
    const d = registry().decide(file(), CHROME, { audioChannels: 'surround' })!;
    expect(d.streamUrl).toBe('/api/media/5/remux?audio=1&ch=6');
    expect(d.note).toContain('AAC 5.1');
  });

  it('forces conversion when voice boost or volume levelling is on, even for playable audio', () => {
    const aac = file({ audioCodec: 'aac', audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, channelLayout: null, title: null, isDefault: true }] });
    expect(registry().decide(aac, CHROME)!.engine).toBe('direct');
    const d = registry().decide(aac, CHROME, { boostVoices: true, levelVolume: true })!;
    expect(d).toMatchObject({ engine: 'remux', streamUrl: '/api/media/5/remux?audio=1&ch=2&voice=1&level=1' });
    expect(d.note).toContain('voices boosted');
  });

  it('builds filter chains that work for any channel layout', () => {
    expect(audioFilters({ audioIndex: 1, copyAudio: false, channels: 2, sourceChannels: 6, boostVoices: true })).toContain('pan=stereo|FL=0.9*FC');
    expect(audioFilters({ audioIndex: 1, copyAudio: false, channels: 6, sourceChannels: 8, boostVoices: true })).toContain('aformat=channel_layouts=5.1,pan=5.1');
    expect(audioFilters({ audioIndex: 1, copyAudio: false, channels: 2, sourceChannels: 2, boostVoices: true })).toContain('equalizer=f=2500');
    expect(audioFilters({ audioIndex: 1, copyAudio: false, channels: 2, sourceChannels: 2, levelVolume: true })).toBe('aresample=async=1,dynaudnorm=f=250:g=15:m=8');
    expect(audioFilters({ audioIndex: 1, copyAudio: false })).toBe('aresample=async=1');
    const args = remuxArgs('/a.mkv', 'h264', { audioIndex: 1, copyAudio: false, channels: 6, sourceChannels: 6, levelVolume: true }, 0).join(' ');
    expect(args).toContain('-af aresample=async=1,dynaudnorm=f=250:g=15:m=8 -c:a aac -ac 6 -b:a 384k');
  });
});

describe('remux helpers', () => {
  it('builds FFmpeg arguments that copy video and convert audio', () => {
    const args = remuxArgs('/media/a.mkv', 'hevc', { audioIndex: 1, copyAudio: false }, 12.5);
    const s = args.join(' ');
    expect(s).toContain('-noaccurate_seek -ss 12.500 -fflags +genpts -protocol_whitelist file -i /media/a.mkv -map 0:v:0 -map 0:1 -c:v copy -tag:v hvc1');
    expect(s).toContain('-af aresample=async=1 -c:a aac -ac 2');
    expect(s).toContain('-movflags frag_keyframe+empty_moov+default_base_moof pipe:1');
    expect(remuxArgs('/a.mkv', 'h264', { audioIndex: null, copyAudio: false }, 0)).not.toContain('-ss');
  });

  it('reads the real stream start from FFmpeg framemd5 output', () => {
    const out = '#format: frame checksums\n#version: 2\n#hash: MD5\n#tb 0: 1/1000\n#media_type 0: video\n#stream#, dts,        pts, duration,     size, hash\n0,     290212,     290295,       42,     1234, abc\n';
    expect(parseFramemd5Start(out)).toBe(290.295);
    expect(parseFramemd5Start('#tb 0: 1/90000\n0, 0, 900000, 3750, 10, x\n')).toBe(10);
    expect(parseFramemd5Start('garbage')).toBeNull();
  });

  it('shifts WebVTT cues and drops cues before the new start', () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nEarly\n\n00:00:21.000 --> 00:00:23.500 line:90%\nLate\n\n01:00:00.000 --> 01:00:01.000\nHour\n';
    expect(shiftVtt(vtt, 20)).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:03.500 line:90%\nLate\n\n00:59:40.000 --> 00:59:41.000\nHour\n');
    expect(shiftVtt(vtt, 0)).toBe(vtt);
  });
});

describe('seek landing', () => {
  /** MD5s of the decoded video frames of `file`, in order. */
  const frames = (file: string, limit?: number) =>
    execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', ...(limit ? ['-frames:v', String(limit)] : []), '-f', 'framemd5', '-'], { maxBuffer: 64 * 1024 * 1024 })
      .toString()
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split(',').pop()!.trim());

  it('returns where the stream really begins, counted from the file start, also when its timestamps do not start at 0', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-landing-'));
    try {
      // An MPEG-TS recording: timestamps begin 10 s in, a keyframe every 2 s.
      const ts = path.join(dir, 'Recording.ts');
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25', '-t', '40', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-keyint_min', '50', '-sc_threshold', '0', '-output_ts_offset', '10', '-f', 'mpegts', '-y', ts]);
      // A typical MKV for comparison: starts at 0, with B-frames.
      const mkv = path.join(dir, 'Movie.mkv');
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25', '-t', '40', '-c:v', 'libx264', '-preset', 'veryfast', '-bf', '2', '-g', '50', '-keyint_min', '50', '-sc_threshold', '0', '-y', mkv]);
      const engine = new RemuxEngine('ffmpeg');
      for (const [file, target] of [[ts, 7.5], [ts, 25.3], [mkv, 7.5], [mkv, 25.3]] as const) {
        const all = frames(file);
        const landing = await engine.seekLanding(file, target);
        expect(Math.abs(landing - target)).toBeLessThan(4);
        // The remux stream the player gets for this seek starts on the very frame at `landing` seconds
        // into the file (25 fps), so subtitles shifted by `landing` line up with it.
        const out = path.join(dir, `stream-${path.basename(file)}-${target}.mp4`);
        fs.writeFileSync(out, execFileSync('ffmpeg', remuxArgs(file, 'h264', { audioIndex: null, copyAudio: false }, target), { maxBuffer: 64 * 1024 * 1024 }));
        expect(frames(out, 1)[0]).toBe(all[Math.round(landing * 25)]);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers again for the same time from memory, and reads the file again once it changed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-landing-'));
    try {
      const mkv = path.join(dir, 'Movie.mkv');
      const make = (gop: number) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-y', mkv]);
      make(100);
      const engine = new RemuxEngine('ffmpeg');
      expect(await engine.seekLanding(mkv, 9)).toBeCloseTo(8, 1);
      // FFmpeg is not asked again (a missing program would give the asked time back).
      const offline = engine as unknown as { ffmpegPath: string };
      offline.ffmpegPath = path.join(dir, 'no-ffmpeg');
      expect(await engine.seekLanding(mkv, 9)).toBeCloseTo(8, 1);
      // Another file at the same place: read again.
      offline.ffmpegPath = 'ffmpeg';
      make(25);
      fs.utimesSync(mkv, new Date(), new Date(Date.now() + 5000));
      expect(await engine.seekLanding(mkv, 9.5)).toBeCloseTo(9, 1);
      expect(await engine.seekLanding(mkv, 9)).toBeCloseTo(9, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('says when the landing is a guess, and uses the keyframes read ahead of time when FFmpeg cannot tell', async () => {
    const engine = new RemuxEngine(path.join(os.tmpdir(), 'no-such-ffmpeg'));
    const missing = path.join(os.tmpdir(), 'vidalune-no-such-file.mkv');
    expect(await engine.findLanding(missing, 9)).toEqual({ start: 9, exact: false });
    expect(await engine.findLanding(missing, 9, [0, 4.004, 8.008, 12.012])).toEqual({ start: 8.008, exact: true });
    expect(await engine.findLanding(missing, 0)).toEqual({ start: 0, exact: true });
    expect(await engine.seekLanding(missing, 9)).toBe(9);
  });

  it('finds the keyframe at or before a time', () => {
    expect(keyframeAtOrBefore([0, 4, 8, 12], 9)).toBe(8);
    expect(keyframeAtOrBefore([0, 4, 8, 12], 8)).toBe(8);
    expect(keyframeAtOrBefore([2, 4], 1)).toBeNull();
    expect(keyframeAtOrBefore([], 5)).toBeNull();
    expect(keyframeAtOrBefore(null, 5)).toBeNull();
  });
});
