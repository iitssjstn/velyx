import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { encodeArgs } from '../src/playback/transcode.js';
import { parseRemuxQuery, remuxArgs, remuxQueryKey } from '../src/playback/remux.js';
import { levelFor, resolveQuality, scaledEncode } from '../src/playback/quality.js';
import { auditLog, mediaFiles, optimizedMedia } from '../src/db/schema.js';
import { addLibrary, createTestEnv, createUser, fakeProbe, setupAdmin, touch, type TestEnv } from './helpers.js';

describe('quality', () => {
  it('Automatic is the original at home and the administrator\'s cap away from home', () => {
    expect(resolveQuality('auto', true, '720p')).toBe('original');
    expect(resolveQuality('auto', false, '720p')).toBe('720p');
    expect(resolveQuality('auto', false, 'original')).toBe('original');
    // An own choice counts everywhere.
    expect(resolveQuality('480p', true, 'original')).toBe('480p');
    expect(resolveQuality('original', false, '480p')).toBe('original');
  });

  it('plays the original for a choice that is not smaller than the source', () => {
    expect(levelFor({ width: 1920, height: 1080 }, '720p')).toBe('720p');
    expect(levelFor({ width: 1920, height: 1080 }, '1080p')).toBeNull();
    expect(levelFor({ width: 1280, height: 720 }, '720p')).toBeNull();
    expect(levelFor({ width: 1280, height: 720 }, '1080p')).toBeNull();
    // A wide film without black bars is 1080p.
    expect(levelFor({ width: 1920, height: 800 }, '1080p')).toBeNull();
    expect(levelFor({ width: 1920, height: 800 }, '720p')).toBe('720p');
    expect(levelFor({ width: 3840, height: 2160 }, '1080p')).toBe('1080p');
    expect(levelFor({ width: null, height: null }, '480p')).toBeNull();
    expect(levelFor({ width: 1920, height: 1080 }, 'original')).toBeNull();
  });

  it('scales down and caps the bitrate for every encoder', () => {
    const software = scaledEncode(encodeArgs('software'), '720p');
    expect(software.output.slice(0, 2)).toEqual(['-vf', "scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2"]);
    expect(software.output[software.output.indexOf('-maxrate') + 1]).toBe('4M');
    expect(software.output[software.output.indexOf('-bufsize') + 1]).toBe('8M');
    const vaapi = scaledEncode(encodeArgs('vaapi', '/dev/dri/renderD128'), '480p');
    expect(vaapi.input).toEqual(['-vaapi_device', '/dev/dri/renderD128']);
    // Scaled before the picture goes to the graphics card.
    expect(vaapi.output[vaapi.output.indexOf('-vf') + 1]).toMatch(/^scale=w='min\(iw,854\)':h='min\(ih,480\)'.*,format=nv12,hwupload$/);
    expect(vaapi.output[vaapi.output.indexOf('-b:v') + 1]).toBe('1500k');
    expect(vaapi.output[vaapi.output.indexOf('-maxrate') + 1]).toBe('1500k');
    expect(vaapi.output[vaapi.output.indexOf('-bufsize') + 1]).toBe('3M');
    const nvenc = scaledEncode(encodeArgs('nvenc'), '1080p');
    expect(nvenc.output[nvenc.output.indexOf('-b:v') + 1]).toBe('0');
    expect(nvenc.output[nvenc.output.indexOf('-maxrate') + 1]).toBe('8M');
    // The original arguments are left alone.
    expect(encodeArgs('software').output).not.toContain('-vf');
  });

  it('reads the size from a stream address, only for converted video', () => {
    const file = { audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, channelLayout: 'stereo', title: null, isDefault: true }] } as never;
    const ok = parseRemuxQuery(file, { audio: '1', vt: '1', h: '720' });
    expect(ok).toMatchObject({ level: '720p' });
    expect(parseRemuxQuery(file, { audio: '1', vt: '1' })).toMatchObject({ level: null });
    expect(parseRemuxQuery(file, { audio: '1', vt: '1', h: '600' })).toEqual({ error: 'Invalid quality.' });
    expect(parseRemuxQuery(file, { audio: '1', h: '720' })).toEqual({ error: 'Invalid quality.' });
    if ('plan' in ok) {
      expect(remuxQueryKey(ok.plan, true, ok.level)).toBe('?audio=1&ch=2&vt=1&h=720');
      expect(remuxQueryKey(ok.plan, true)).toBe('?audio=1&ch=2&vt=1');
      expect(remuxArgs('/in.mkv', 'hevc', ok.plan, 0, scaledEncode(encodeArgs('software'), '720p'))).toContain("scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2");
    }
  });
});

describe('a smaller picture with real FFmpeg', () => {
  it('makes 854x480 of a 1280x720 file, and keeps a wide picture wide', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-quality-'));
    try {
      const size = (input: string, wanted: '480p' | '720p') => {
        const out = path.join(dir, `out-${wanted}.mp4`);
        const plan = { audioIndex: null, copyAudio: false };
        const args = remuxArgs(input, 'h264', plan, 0, scaledEncode(encodeArgs('software'), wanted)).map((a) => (a === 'pipe:1' ? out : a));
        execFileSync('ffmpeg', [...args.slice(0, -1), '-y', out]);
        return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out]).toString().trim();
      };
      const hd = path.join(dir, 'hd.mp4');
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-y', hd]);
      expect(size(hd, '480p')).toBe('854,480');
      const wide = path.join(dir, 'wide.mp4');
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x800:rate=25', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-y', wide]);
      expect(size(wide, '720p')).toBe('1280,534');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('quality in /api/media/:id/playback', () => {
  let env: TestEnv;
  let admin: string;
  let fileId: number;
  const caps = { containers: ['mp4', 'mkv'], videoCodecs: ['h264', 'hevc'], audioCodecs: ['aac'], tenBitCodecs: [], hdr: false };
  const AWAY = '203.0.113.7';

  beforeEach(async () => {
    env = await createTestEnv();
    admin = await setupAdmin(env.app);
    touch(path.join(env.mediaDir, 'Movies', 'Film (2020).mkv'));
    await addLibrary(env, admin, 'movies', 'Movies');
    fileId = env.ctx.db.select().from(mediaFiles).get()!.id;
  });
  afterEach(async () => env.cleanup());

  async function transcodingOn() {
    env.ctx.settings.update({ transcoding: { enabled: true, encoder: 'auto', maxStreams: null } });
    await env.ctx.transcoding.detect();
  }
  const play = (payload: Record<string, unknown>, remoteAddress?: string) =>
    env.app.inject({ method: 'POST', url: `/api/media/${fileId}/playback`, headers: { cookie: admin }, payload: { ...caps, ...payload }, ...(remoteAddress ? { remoteAddress } : {}) });

  it('validates the choice', async () => {
    expect((await play({ quality: '4k' })).statusCode).toBe(400);
    expect((await play({ quality: 720 })).statusCode).toBe(400);
  });

  it('plays the original by default and on Original', async () => {
    for (const quality of [undefined, 'original']) {
      const res = await play(quality ? { quality } : {});
      expect(res.statusCode).toBe(200);
      expect(res.json().decision.engine).toBe('direct');
      expect(res.json().quality).toEqual({ choice: quality ?? 'auto', applied: 'original', limited: false });
    }
  });

  it('converts to a smaller size, also in pieces (HLS), and the stream checks the size', async () => {
    await transcodingOn();
    const res = await play({ quality: '720p' });
    expect(res.statusCode).toBe(200);
    expect(res.json().decision.engine).toBe('transcode');
    expect(res.json().decision.streamUrl).toMatch(/\/remux\?.*&vt=1&h=720$/);
    expect(res.json().decision.hlsUrl).toMatch(/\/hls\/index\.m3u8\?.*&vt=1&h=720$/);
    expect(res.json().quality).toEqual({ choice: '720p', applied: '720p', limited: false });
    const list = await env.app.inject({ url: res.json().decision.hlsUrl, headers: { cookie: admin } });
    expect(list.statusCode).toBe(200);
    expect(list.body).toContain('init.mp4?audio=1&copy=1&vt=1&h=720');
    expect(list.body).toContain('seg/0.m4s?audio=1&copy=1&vt=1&h=720');
    // Another size or a size without conversion is refused before FFmpeg starts.
    expect((await env.app.inject({ url: `/api/media/${fileId}/remux?audio=1&ch=2&vt=1&h=600`, headers: { cookie: admin } })).statusCode).toBe(400);
    expect((await env.app.inject({ url: `/api/media/${fileId}/remux?audio=1&ch=2&h=720`, headers: { cookie: admin } })).statusCode).toBe(400);
  });

  it('a choice above the source plays the original', async () => {
    await transcodingOn();
    env.ctx.db.update(mediaFiles).set({ width: 1280, height: 720 }).where(eq(mediaFiles.id, fileId)).run();
    const res = await play({ quality: '1080p' });
    expect(res.json().decision.engine).toBe('direct');
    expect(res.json().quality).toEqual({ choice: '1080p', applied: 'original', limited: false });
  });

  it('says so when the size cannot be made here (conversion off, no copy)', async () => {
    const res = await play({ quality: '480p' });
    expect(res.json().decision.engine).toBe('direct');
    expect(res.json().quality).toEqual({ choice: '480p', applied: 'original', limited: true });
  });

  it('Automatic: the original at home, the administrator\'s cap away from home', async () => {
    await transcodingOn();
    env.ctx.settings.update({ remoteQuality: '480p' });
    const home = await play({ quality: 'auto' }, '192.168.1.20');
    expect(home.json().quality.applied).toBe('original');
    expect(home.json().decision.engine).toBe('direct');
    const away = await play({}, AWAY);
    expect(away.json().quality).toEqual({ choice: 'auto', applied: '480p', limited: false });
    expect(away.json().decision.streamUrl).toMatch(/&vt=1&h=480$/);
    // An own choice away from home is kept.
    expect((await play({ quality: 'original' }, AWAY)).json().quality.applied).toBe('original');
  });

  it('plays the stored copy of that size instead of converting', async () => {
    await transcodingOn();
    const source = env.ctx.db.select().from(mediaFiles).get()!;
    const outputPath = path.join(env.dir, 'data', 'optimized', String(source.id), 'compat-720p.mp4');
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, 'copy');
    const now = Date.now();
    const copy = env.ctx.db.insert(optimizedMedia).values({
      mediaFileId: source.id, profile: 'compat-720p', status: 'ready', progress: 100, outputPath, sourceSize: source.size, sourceMtimeMs: source.mtimeMs,
      outputSize: 4, probeJson: JSON.stringify(fakeProbe({ container: 'mp4', width: 1280, height: 720 })), createdAt: now, updatedAt: now,
    }).returning().get();
    const res = await play({ quality: '720p' });
    expect(res.json().decision.engine).toBe('direct');
    expect(res.json().decision.optimized).toEqual({ id: copy.id, profile: 'compat-720p' });
    expect(res.json().decision.streamUrl).toBe(`/api/media/${fileId}/stream?optimized=${copy.id}`);
    expect(res.json().quality).toEqual({ choice: '720p', applied: '720p', limited: false });
    // 480p has no copy: converted live.
    expect((await play({ quality: '480p' })).json().decision.streamUrl).toMatch(/&vt=1&h=480$/);
  });

  it('only an administrator sets the cap away from home, and it is logged', async () => {
    const user = await createUser(env.app, admin, 'viewer');
    const put = (cookie: string, payload: Record<string, unknown>) => env.app.inject({ method: 'PUT', url: '/api/admin/settings', headers: { cookie }, payload });
    expect((await env.app.inject({ url: '/api/admin/settings', headers: { cookie: admin } })).json().remoteQuality).toBe('original');
    expect((await put(user.cookie, { remoteQuality: '720p' })).statusCode).toBe(403);
    for (const bad of ['auto', '4k', 720]) expect((await put(admin, { remoteQuality: bad })).statusCode).toBe(400);
    const res = await put(admin, { remoteQuality: '720p' });
    expect(res.statusCode).toBe(200);
    expect(res.json().remoteQuality).toBe('720p');
    expect(env.ctx.settings.get().remoteQuality).toBe('720p');
    const audit = env.ctx.db.select().from(auditLog).where(eq(auditLog.action, 'settings.updated')).all();
    expect(audit.some((a) => a.detail?.includes('remoteQuality'))).toBe(true);
  });
});
