import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaFiles } from '../src/db/schema.js';
import { scaledEncode } from '../src/playback/quality.js';
import { detectEncoders, encodeArgs, encodeFor, isHdr, toneMapFilter, toneMapped } from '../src/playback/transcode.js';
import { createFfprobe } from '../src/services/probe.js';
import { addLibrary, createTestEnv, setupAdmin, type TestEnv } from './helpers.js';

const hasBinary = (bin: string) => {
  try {
    execFileSync(bin, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const available = hasBinary('ffprobe') && hasBinary('ffmpeg');

const filters = (output: string[]) => output[output.indexOf('-vf') + 1]!;

describe('HDR to SDR when the video is converted', () => {
  it('knows which ranges are HDR', () => {
    expect(['HDR10', 'HLG', 'DV'].every(isHdr)).toBe(true);
    expect([null, undefined, 'SDR'].some(isHdr)).toBe(false);
  });

  it('names the source transfer outright: PQ for HDR10 and Dolby Vision, HLG for HLG', () => {
    expect(toneMapFilter('HDR10')).toContain('tin=smpte2084');
    expect(toneMapFilter('DV')).toContain('tin=smpte2084');
    expect(toneMapFilter('HLG')).toContain('tin=arib-std-b67');
    expect(toneMapFilter('HDR10')).toMatch(/tonemap=tonemap=hable.*format=yuv420p$/);
  });

  it('tone maps before the VAAPI upload, and tags the stream as SDR', () => {
    const vaapi = toneMapped(encodeArgs('vaapi', '/dev/dri/renderD128'), 'HDR10');
    expect(filters(vaapi.output)).toBe(`${toneMapFilter('HDR10')},format=nv12,hwupload`);
    const software = toneMapped(encodeArgs('software'), 'HLG');
    expect(filters(software.output)).toBe(toneMapFilter('HLG'));
    expect(software.output.join(' ')).toContain('-color_primaries bt709 -color_trc bt709 -colorspace bt709');
  });

  it('scales down first, so less picture is tone mapped', () => {
    const encode = scaledEncode(toneMapped(encodeArgs('software'), 'HDR10'), '720p');
    expect(filters(encode.output)).toMatch(/^scale=.*,zscale=tin=smpte2084/);
  });

  it('leaves SDR video alone, and HDR too when this FFmpeg cannot tone map', () => {
    const base = encodeArgs('software');
    expect(encodeFor(base, { videoRange: 'SDR' }, true)).toBe(base);
    expect(encodeFor(base, { videoRange: null }, true)).toBe(base);
    expect(encodeFor(base, { videoRange: 'HDR10' }, false)).toBe(base);
    expect(filters(encodeFor(base, { videoRange: 'HDR10' }, true).output)).toContain('tonemap');
  });

  it('reports no tone mapping when FFmpeg cannot run the filters', async () => {
    const support = await detectEncoders('ffmpeg', async () => false, []);
    expect(support.toneMap).toBe(false);
  });
});

describe.skipIf(!available)('real FFmpeg: HDR10 converted for a browser without HEVC', () => {
  let env: TestEnv;
  let admin: string;
  let fileId: number;

  beforeAll(async () => {
    env = await createTestEnv({ prober: createFfprobe('ffprobe'), encoderDetector: (ffmpeg) => detectEncoders(ffmpeg, undefined, []) });
    admin = await setupAdmin(env.app);
    const dir = path.join(env.mediaDir, 'movies');
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('ffmpeg', [
      '-v', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=1',
      '-vf', 'setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc',
      '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le',
      '-x265-params', 'log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc',
      '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc',
      path.join(dir, 'Hdr Film (2021).mkv'),
    ]);
    await addLibrary(env, admin, 'movies', 'movies');
    fileId = env.ctx.db.select().from(mediaFiles).get()!.id;
    env.ctx.settings.update({ transcoding: { enabled: true, encoder: 'software', maxStreams: null } });
    await env.ctx.transcoding.detect();
  }, 60000);

  afterAll(async () => {
    await env?.cleanup();
  });

  it('finds that this FFmpeg tone maps', () => {
    expect(env.ctx.transcoding.support?.toneMap).toBe(true);
  });

  it('says the HDR is tone mapped instead of warning about flat colours', async () => {
    const firefox = { containers: ['mp4', 'webm'], videoCodecs: ['h264', 'vp9', 'av1'], tenBitCodecs: ['vp9', 'av1'], audioCodecs: ['aac', 'opus'], hdr: false };
    const res = (await env.app.inject({ method: 'POST', url: `/api/media/${fileId}/playback`, headers: { cookie: admin }, payload: firefox })).json();
    expect(res.decision).toMatchObject({ engine: 'transcode', toneMapped: true });
    expect(res.decision.note).toContain('HDR tone mapped to SDR');
    expect(res.analysis.warnings.join(' ')).not.toContain('without tone mapping');
  });

  it('streams 8-bit BT.709 video, not HDR tags on an SDR picture', async () => {
    const stream = await env.app.inject({ url: `/api/media/${fileId}/remux?vt=1`, headers: { cookie: admin } });
    expect(stream.statusCode).toBe(200);
    const out = path.join(env.mediaDir, 'tonemapped.mp4');
    fs.writeFileSync(out, stream.rawPayload);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', out]).toString()).streams[0];
    expect(probe).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', color_transfer: 'bt709', color_primaries: 'bt709' });
  }, 60000);
});
