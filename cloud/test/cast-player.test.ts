import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildCloudApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type DB } from '../src/db/client.js';
import { ProgressSaver, progressReport, progressTarget, SAVE_EVERY_MS, SETTLE_AFTER_SEC, START_SLACK_SEC, START_TRIES } from '../web/cast/progress.js';
import { needsTracks, showsSplash, startOptions } from '../web/cast/screen.js';
import { barVisible, ccLabel, cssColor, cueCss, fileTimes, formatTime, SHOW_FOR_MS, SubtitleLoad, SUBTITLE_ERROR_FOR_MS, SUBTITLE_LOADING_AFTER_MS } from '../web/cast/overlay.js';
import { HOME_CHECK_MS, HOME_REMEMBER_MS, homeChecker, homeOf, preferHome, rewrite } from '../web/cast/home.js';
import { REFUSED_FOR_MS, dolbyError, dolbyOf, playsDolby, refusals, takeDolby } from '../web/cast/dolby.js';
import { castStyle, castUrl, controlsFor, cycleStyle, DEFAULT_TV_STYLE, initialState, keyOf, loadRequestFor, press, segmentMarks, serverOf, skipAt, tabsFor, tvStyleFrom, upNextStart, words, type RemoteState } from '../web/cast/remote.js';

let dir: string;
let db: DB;
let app: FastifyInstance;

afterEach(async () => {
  await app?.close();
  db?.$client.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

/** What a Chromecast with Google TV says it is. */
const CHROMECAST = 'Mozilla/5.0 (Linux; Android 12; Build/STTE.230615.005) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5735.196 Safari/537.36 CrKey/1.56.500000 DeviceType/AndroidTV';

/** A request as a Chromecast makes it (the Host header decides what the service is). */
async function get(host: string, url: string, method = 'GET', userAgent = CHROMECAST): Promise<{ status: number; type: string; body: string; headers: http.IncomingHttpHeaders }> {
  const { port } = app.server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { host, 'user-agent': userAgent } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type'] ?? ''), body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function start() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-cast-'));
  const config = loadConfig({ DATA_DIR: dir, PUBLIC_URL: 'https://vidalune.example' });
  db = openDatabase(config.dbPath);
  app = await buildCloudApp(config, db);
  await app.listen({ port: 0, host: '127.0.0.1' });
}

describe('cast.vidalune.com', () => {
  it('serves Vidalune\'s cast player, and nothing else of the service', async () => {
    await start();
    const page = await get('cast.vidalune.example', '/');
    expect(page.status).toBe(200);
    expect(page.type).toContain('text/html');
    expect(page.body).toContain('https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js');
    // Vidalune's own player: Google's framework plays into Vidalune's video, not into its own player with its bar.
    expect(page.body).toContain('<video id="video">');
    expect(page.body).not.toContain('<cast-media-player>');
    for (const id of ['splash', 'bar', 'title', 'played', 'paused', 'waiting', 'cue-style', 'controls', 'menu', 'skip', 'upnext', 'keys', 'subload', 'cc']) expect(page.body, id).toContain(`id="${id}"`);
    expect(page.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    for (const [file, type] of [['receiver.js', 'text/javascript'], ['progress.js', 'text/javascript'], ['screen.js', 'text/javascript'], ['overlay.js', 'text/javascript'], ['remote.js', 'text/javascript'], ['home.js', 'text/javascript'], ['dolby.js', 'text/javascript'], ['cast.css', 'text/css'], ['logo.svg', 'image/svg+xml']]) {
      const res = await get('cast.vidalune.example', `/${file}`);
      expect(res.status, file).toBe(200);
      expect(res.type, file).toContain(type);
    }
    // Dark everywhere: the light letters of the logo vanish on a white screen.
    const css = (await get('cast.vidalune.example', '/cast.css')).body;
    expect(css).toMatch(/html, body \{[^}]*background: #0f0d15/);
    expect(css).toMatch(/#splash \{[^}]*background: #0f0d15/);
    expect((await get('cast.vidalune.example', '/receiver.js')).body).toContain("setMediaElement(video)");
    expect((await get('cast.vidalune.example', '/robots.txt')).body).toContain('Disallow: /');
    // Only a Chromecast (or a TV with Chromecast built in) gets the player; a browser does not.
    const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
    for (const url of ['/', '/receiver.js', '/cast.css', '/logo.svg']) {
      const res = await get('cast.vidalune.example', url, 'GET', desktop);
      expect(res.status, url).toBe(404);
      expect(res.body, url).not.toContain('cast-media-player');
    }
    expect((await get('cast.vidalune.example', '/', 'GET', '')).status).toBe(404);
    expect((await get('cast.vidalune.example', '/', 'GET', 'Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Safari/537.36 CrKey/1.54.250320')).status).toBe(200);
    // Not the account service, not other files, not a relay address.
    for (const url of ['/api/account', '/account', '/progress.d.ts', '/overlay.d.ts', '/remote.d.ts', '/dolby.d.ts', '/../index.html', '/%2e%2e/index.html', '/admin']) expect((await get('cast.vidalune.example', url)).status, url).toBe(404);
    expect((await get('cast.vidalune.example', '/', 'POST')).status).toBe(404);
    expect(app.relay.slugOf({ headers: { host: 'cast.vidalune.example' } } as http.IncomingMessage)).toBeNull();
    // The website itself is unchanged.
    expect((await get('vidalune.example', '/')).body).not.toContain('cast-media-player');
  });
});

describe('the cast player\'s own screen', () => {
  it('covers Google\'s white screen until the TV plays', () => {
    for (const state of ['IDLE', 'LOADING', undefined, null]) expect(showsSplash(state), String(state)).toBe(true);
    for (const state of ['PLAYING', 'PAUSED', 'BUFFERING']) expect(showsSplash(state), state).toBe(false);
  });

  it('starts Google\'s framework without its own controls over Vidalune\'s', () => {
    class UiConfig { touchScreenOptimizedApp?: boolean; }
    expect(startOptions(UiConfig).uiConfig).toEqual({ touchScreenOptimizedApp: true });
    const receiver = fs.readFileSync(new URL('../web/cast/receiver.js', import.meta.url), 'utf8');
    expect(receiver).toContain('context.start(startOptions(cast.framework.ui.UiConfig));');
  });

  it('puts the subtitle the sender asked for back when the title loaded without it', () => {
    expect(needsTracks([2], [], [1, 2])).toBe(true);
    // One is on already, none was asked for, or the title does not have it: left alone.
    expect(needsTracks([2], [2], [1, 2])).toBe(false);
    expect(needsTracks([], [], [1, 2])).toBe(false);
    expect(needsTracks([5], [], [1, 2])).toBe(false);
    expect(needsTracks(undefined, undefined, undefined)).toBe(false);
    const receiver = fs.readFileSync(new URL('../web/cast/receiver.js', import.meta.url), 'utf8');
    expect(receiver).toContain('restoreTracks();');
  });
});

describe('the cast player\'s own bar and subtitles', () => {
  it('shows the time in the file, also when the stream starts further in', () => {
    expect(formatTime(47 * 60 + 45)).toBe('47:45');
    expect(formatTime(3845)).toBe('1:04:05');
    expect(formatTime(-3)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    // A repackaged stream that begins 600 s into a 2865 s episode, 104 s in.
    expect(fileTimes({ offset: 600, durationSec: 2865 }, 104, 2265)).toEqual({ position: 704, length: 2865 });
    // Another sender: only what the TV knows.
    expect(fileTimes(null, 104, 2865)).toEqual({ position: 104, length: 2865 });
    expect(fileTimes(null, 10, Number.NaN)).toEqual({ position: 10, length: 0 });
  });

  it('keeps the bar up while paused or waiting, and for a while after the last change', () => {
    expect(barVisible('PLAYING', 1000, 1000 + SHOW_FOR_MS - 1)).toBe(true);
    expect(barVisible('PLAYING', 1000, 1000 + SHOW_FOR_MS)).toBe(false);
    expect(barVisible('PAUSED', 0, 1e9)).toBe(true);
    expect(barVisible('BUFFERING', 0, 1e9)).toBe(true);
  });

  it('draws the subtitles in the sender\'s style, without a black box when it asks for none', () => {
    expect(cssColor('#FFE14DFF')).toBe('rgba(255, 225, 77, 1)');
    expect(cssColor('#00000099')).toBe('rgba(0, 0, 0, 0.6)');
    expect(cssColor('#123456')).toBe('rgba(18, 52, 86, 1)');
    expect(cssColor('red')).toBeNull();
    const yellow = cueCss({ fontScale: 1.2, foregroundColor: '#FFE14DFF', backgroundColor: '#00000001', edgeType: 'OUTLINE', edgeColor: '#000000FF' });
    expect(yellow).toContain('color: rgba(255, 225, 77, 1) !important');
    expect(yellow).toContain('background-color: rgba(0, 0, 0, 0.004) !important');
    expect(yellow).toContain('font-size: 5.52vh');
    expect(yellow).toContain('-2px -2px 0 rgba(0, 0, 0, 1)');
    expect(cueCss({ backgroundColor: '#000000EB' })).toContain('background-color: rgba(0, 0, 0, 0.922)');
    // The Android sender leaves a see-through background out altogether: still no black box.
    expect(cueCss({ foregroundColor: '#FFFFFFFF', edgeType: 'DROP_SHADOW' })).toContain('background-color: rgba(0, 0, 0, 0) !important');
    expect(cueCss(null)).toContain('background-color: rgba(0, 0, 0, 0) !important');
    expect(cueCss({ edgeType: 'NONE' })).toContain('text-shadow: none !important');
  });
  it('shows that subtitles are on, and which, next to the time', () => {
    expect(ccLabel({ name: 'English', language: 'en' })).toBe('CC · English');
    expect(ccLabel({ name: '', language: 'nl' })).toBe('CC · Dutch');
    // A downloaded subtitle is named after its release: only the language fits beside the time.
    expect(ccLabel({ name: 'English · GalaxyRG256 - Shang.Chi.and.the.Legend.of.the.Ten.Rings.2021.1080p.BluRay', language: 'en' })).toBe('CC · English');
    expect(ccLabel({ name: 'Eigen ondertitel' })).toBe('CC · Eigen ondertitel');
    expect(ccLabel({})).toBe('CC');
    expect(ccLabel(null)).toBe('');
  });

  it('says the subtitle is loading while the server still reads it, and when it could not be loaded', async () => {
    let now = 0;
    const answers = new Map<string, (ok: boolean) => void>();
    const asked: string[] = [];
    const load = new SubtitleLoad((url) => {
      asked.push(url);
      return new Promise<boolean>((resolve) => answers.set(url, resolve));
    }, () => now);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    load.watch('https://s/sub/1.vtt');
    await settle();
    // A file that is there at once does not flash the message.
    expect(load.shown()).toBeNull();
    now = SUBTITLE_LOADING_AFTER_MS;
    expect(load.shown()).toBe('loading');
    // Asked once, also when the TV reports the same subtitle again.
    load.watch('https://s/sub/1.vtt');
    expect(asked).toEqual(['https://s/sub/1.vtt']);
    answers.get('https://s/sub/1.vtt')!(true);
    await settle();
    expect(load.shown()).toBeNull();
    // Off, and back to the one that loaded: nothing to wait for.
    load.watch(null);
    expect(load.shown()).toBeNull();
    load.watch('https://s/sub/1.vtt');
    expect(load.shown()).toBeNull();
    expect(asked).toHaveLength(1);
    // Another one that fails: the message says so for a while.
    load.watch('https://s/sub/2.vtt');
    await settle();
    now += SUBTITLE_LOADING_AFTER_MS;
    expect(load.shown()).toBe('loading');
    answers.get('https://s/sub/2.vtt')!(false);
    await settle();
    expect(load.shown()).toBe('error');
    now += SUBTITLE_ERROR_FOR_MS;
    expect(load.shown()).toBeNull();
    // An answer for a subtitle that is no longer chosen changes nothing.
    load.watch('https://s/sub/3.vtt');
    await settle();
    load.watch(null);
    answers.get('https://s/sub/3.vtt')!(false);
    await settle();
    expect(load.shown()).toBeNull();
    // A network error counts as not loaded.
    const failing = new SubtitleLoad(() => Promise.reject(new Error('offline')), () => now);
    failing.watch('https://s/sub/4.vtt');
    await settle();
    await settle();
    expect(failing.shown()).toBe('error');
  });
});

describe('the cast player saving where the TV is', () => {
  const item = { url: 'https://abc.media.vidalune.com:32400/api/cast/progress?cast=t', offset: 0, durationSec: 6000 };

  it('takes the address only from a Vidalune sender, over https', () => {
    expect(progressTarget({ vidalune: { progressUrl: item.url, offset: 0, durationSec: 6000 } })).toEqual(item);
    expect(progressTarget({ vidalune: { progressUrl: 'http://192.168.1.5/api/cast/progress' } })).toBeNull();
    expect(progressTarget(undefined)).toBeNull();
    expect(progressTarget({ other: true })).toBeNull();
  });

  it('saves the position in the file, the length, and the end as watched to the end', () => {
    expect(progressReport(item, 600.04, 6000)).toEqual({ positionSec: 600, durationSec: 6000 });
    // A stream that starts later in the file counts from there; without a length, the stream's.
    expect(progressReport({ ...item, offset: 120, durationSec: 0 }, 30, 5880)).toEqual({ positionSec: 150, durationSec: 6000 });
    expect(progressReport(item, 5990, 6000, true)).toEqual({ positionSec: 6000, durationSec: 6000 });
    // Not started, or no length: nothing.
    expect(progressReport(item, 0, 6000)).toBeNull();
    expect(progressReport({ ...item, durationSec: 0 }, 10, Number.NaN)).toBeNull();
  });

  it('saves every 10 seconds while playing, at once on pause and stop, and never for a title that did not play', async () => {
    let clock = 0;
    const sent: Array<{ url: string; body: unknown }> = [];
    const saver = new ProgressSaver((url, body) => sent.push({ url, body }), () => clock);
    const flush = () => new Promise((r) => setTimeout(r, 0));
    saver.start(item);
    // Loaded at its resume point but stopped before it played: the resume point is kept.
    saver.save(0, 6000);
    saver.finish(0, 6000);
    await flush();
    expect(sent).toEqual([]);

    saver.start(item);
    clock = SAVE_EVERY_MS;
    saver.tick(100, 6000);
    clock += 1000;
    saver.tick(101, 6000);
    await flush();
    expect(sent.map((s) => s.body)).toEqual([{ positionSec: 100, durationSec: 6000 }]);
    clock += SAVE_EVERY_MS;
    saver.tick(111, 6000);
    saver.save(112, 6000);
    saver.finish(113, 6000);
    await flush();
    expect(sent.map((s) => s.body)).toEqual([100, 111, 112, 113].map((positionSec) => ({ positionSec, durationSec: 6000 })));
    expect(sent.every((s) => s.url === item.url)).toBe(true);
    // After it finished nothing more goes out for it.
    saver.tick(200, 6000);
    await flush();
    expect(sent).toHaveLength(4);
  });

  it('keeps going when a save fails', async () => {
    let calls = 0;
    const saver = new ProgressSaver(() => {
      calls++;
      throw new Error('offline');
    });
    saver.start(item);
    saver.tick(50, 6000);
    saver.save(60, 6000);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(2);
  });

  it('keeps the resume point until the TV got there (it may begin at the start of the stream first)', async () => {
    const sent: Array<{ body: unknown }> = [];
    let clock = 0;
    const saver = new ProgressSaver((_url, body) => sent.push({ body }), () => clock);
    saver.start(item, 2700);
    // The TV plays from the beginning for a moment: nothing saved, also not when paused or stopped.
    saver.tick(3, 6000);
    clock += SAVE_EVERY_MS;
    saver.tick(14, 6000);
    saver.save(14, 6000);
    await new Promise((resolve) => setTimeout(resolve));
    expect(sent).toHaveLength(0);
    // Sent to the resume point (a keyframe just before it counts too): saved from there on.
    saver.tick(2700 - START_SLACK_SEC + 1, 6000);
    clock += SAVE_EVERY_MS;
    saver.tick(2712, 6000);
    saver.finish(2712, 6000);
    await new Promise((resolve) => setTimeout(resolve));
    expect(sent.at(-1)?.body).toEqual({ positionSec: 2712, durationSec: 6000 });
  });

  it('sends the TV to the resume point again when it began before it, a few times', () => {
    const saver = new ProgressSaver(() => undefined);
    saver.start(item, 2700);
    const seeks: Array<number | null> = [];
    for (let second = 0; second < 30; second++) {
      seeks.push(saver.startSeek(second));
      saver.tick(second, 6000);
    }
    expect(seeks.filter((s) => s !== null)).toEqual(Array(START_TRIES).fill(2700));
    // There already, or no resume point: left alone.
    saver.start(item, 2700);
    expect(saver.startSeek(2695)).toBeNull();
    saver.start(item);
    expect(saver.startSeek(0)).toBeNull();
  });

  it('saves once the TV played a minute elsewhere: it did not get to the resume point, or the viewer went back', async () => {
    const sent: Array<{ body: unknown }> = [];
    let clock = 0;
    const saver = new ProgressSaver((_url, body) => sent.push({ body }), () => clock);
    saver.start(item, 2700);
    for (let second = 0; second < SETTLE_AFTER_SEC - 1; second++) {
      clock += 1000;
      saver.tick(second, 6000);
    }
    await new Promise((resolve) => setTimeout(resolve));
    expect(sent).toHaveLength(0);
    clock += 1000;
    saver.tick(SETTLE_AFTER_SEC, 6000);
    saver.finish(SETTLE_AFTER_SEC + 5, 6000);
    await new Promise((resolve) => setTimeout(resolve));
    expect(sent.at(-1)?.body).toEqual({ positionSec: SETTLE_AFTER_SEC + 5, durationSec: 6000 });
  });
});

describe('the cast player with a remote', () => {
  const ctx = { controls: controlsFor({ audioTracks: 2, hasNext: true }), tabs: tabsFor({ audioTracks: 2 }), items: { subtitles: 3, audio: 2, style: 3 }, selected: { subtitles: 2, audio: 1, style: 0 } };

  it('knows the keys of a remote and of a keyboard', () => {
    expect(keyOf({ key: 'ArrowLeft' })).toBe('left');
    expect(keyOf({ keyCode: 22 })).toBe('right');
    expect(keyOf({ keyCode: 23 })).toBe('ok');
    expect(keyOf({ key: 'Enter' })).toBe('ok');
    expect(keyOf({ key: 'MediaPlayPause' })).toBe('playpause');
    for (const event of [{ key: 'Escape' }, { key: 'GoBack' }, { keyCode: 4 }, { keyCode: 461 }]) expect(keyOf(event)).toBe('back');
    expect(keyOf({ key: 'a' })).toBeNull();
  });

  it('shows only the buttons and tabs that do something for this title', () => {
    expect(controlsFor({ audioTracks: 1, hasNext: false })).toEqual(['back', 'play', 'forward', 'subtitles']);
    expect(controlsFor({ audioTracks: 2, hasNext: true })).toEqual(['back', 'play', 'forward', 'subtitles', 'audio', 'next']);
    expect(tabsFor({ audioTracks: 1 })).toEqual(['subtitles', 'style']);
    expect(tabsFor({ audioTracks: 3 })).toEqual(['subtitles', 'audio', 'style']);
  });

  it('plays, jumps and brings up the buttons with nothing open; Back is left to the TV', () => {
    const s = initialState();
    expect(press(s, 'ok', ctx).action).toEqual({ type: 'toggle' });
    expect(press(s, 'left', ctx).action).toEqual({ type: 'seek', by: -10 });
    expect(press(s, 'right', ctx).action).toEqual({ type: 'seek', by: 10 });
    const up = press(s, 'up', ctx);
    expect(up.state.open).toBe('bar');
    expect(ctx.controls[up.state.focus]).toBe('play');
    const back = press(s, 'back', ctx);
    expect(back.handled).toBe(false);
    // OK skips the intro while that is offered.
    expect(press(s, 'ok', { ...ctx, skip: true }).action).toEqual({ type: 'skip' });
  });

  it('moves between the buttons and does what the chosen one says', () => {
    let s = press(initialState(), 'up', ctx).state;
    s = press(s, 'left', ctx).state;
    expect(press(s, 'ok', ctx).action).toEqual({ type: 'seek', by: -10 });
    s = press(s, 'left', ctx).state;
    expect(s.focus).toBe(0);
    for (let i = 0; i < 9; i += 1) s = press(s, 'right', ctx).state;
    expect(ctx.controls[s.focus]).toBe('next');
    expect(press(s, 'ok', ctx).action).toEqual({ type: 'next' });
    expect(press(s, 'down', ctx).state.open).toBe('none');
    expect(press(s, 'back', ctx).state.open).toBe('none');
  });

  it('opens the menu on the chosen subtitle, moves through it and between tabs, and picks', () => {
    let s: RemoteState = { ...initialState(), open: 'bar', focus: 3 };
    s = press(s, 'ok', ctx).state;
    expect(s).toMatchObject({ open: 'menu', tab: 'subtitles', item: 2 });
    s = press(s, 'down', ctx).state;
    expect(s.item).toBe(2);
    s = press(s, 'up', ctx).state;
    expect(press(s, 'ok', ctx).action).toEqual({ type: 'pick', tab: 'subtitles', index: 1 });
    s = press(s, 'right', ctx).state;
    expect(s).toMatchObject({ tab: 'audio', item: 1 });
    s = press(s, 'right', ctx).state;
    s = press(s, 'right', ctx).state;
    expect(s).toMatchObject({ tab: 'style', item: 0 });
    expect(press(s, 'back', ctx).state.open).toBe('bar');
  });

  it('starts or puts away the next episode from its card', () => {
    const card = { ...ctx, upNext: true };
    const s = initialState();
    expect(press(s, 'ok', card).action).toEqual({ type: 'next' });
    const right = press(s, 'right', card).state;
    expect(press(right, 'ok', card).action).toEqual({ type: 'dismissNext' });
    expect(press(s, 'back', card).action).toEqual({ type: 'dismissNext' });
    expect(press(s, 'up', card).state.open).toBe('bar');
  });

  it('offers skipping the recap, intro and credits as the website does', () => {
    const segments = { recap: { start: 0, end: 40 }, intro: { start: 60, end: 120, confidence: 'high' }, credits: { start: 2500, end: 2600 }, postCredits: { start: 2600, end: 2650 } };
    expect(skipAt(segments, 10)).toEqual({ kind: 'recap', to: 40 });
    expect(skipAt(segments, 60.5)).toBeNull();
    expect(skipAt(segments, 70)).toEqual({ kind: 'intro', to: 120 });
    expect(skipAt(segments, 119.5)).toBeNull();
    expect(skipAt(segments, 2510)).toEqual({ kind: 'credits', to: 2600 });
    expect(skipAt(null, 10)).toBeNull();
    expect(segmentMarks(segments, 2650)).toEqual([0.0151, 0.0226, 0.0453, 0.9434, 0.9811]);
  });

  it('brings the next episode card up at the end credits, or near the end', () => {
    expect(upNextStart({ credits: { start: 2500, end: 2598 } }, 2600)).toBe(2500);
    expect(upNextStart({ credits: { start: 2500, end: 2598 }, postCredits: { start: 2598, end: 2600 } }, 2600)).toBe(2588);
    expect(upNextStart(null, 2600)).toBe(2588);
    expect(upNextStart(null, 0)).toBeNull();
  });

  it('chooses the subtitle style on the TV, without a black box when the background is off', () => {
    let style = cycleStyle(DEFAULT_TV_STYLE, 0);
    expect(style.size).toBe('large');
    style = cycleStyle(cycleStyle(style, 2), 2);
    expect(style.background).toBe('solid');
    style = cycleStyle(style, 2);
    expect(castStyle(style).backgroundColor).toBe('#00000001');
    expect(tvStyleFrom(castStyle({ size: 'xlarge', color: 'yellow', background: 'translucent' }))).toEqual({ size: 'xlarge', color: 'yellow', background: 'translucent' });
    expect(tvStyleFrom(null)).toEqual(DEFAULT_TV_STYLE);
  });

  it('loads the next episode itself, from the session the server gave the TV', () => {
    expect(serverOf('https://abc.media.vidalune.example:32400/api/cast/progress?cast=tok')).toEqual({ base: 'https://abc.media.vidalune.example:32400', token: 'tok' });
    expect(serverOf('not a url')).toBeNull();
    expect(serverOf('https://abc.example/api/cast/progress')).toBeNull();
    expect(castUrl('https://s.example', '/api/media/7/hls/index.m3u8?audio=1', 't', 0)).toBe('https://s.example/api/media/7/hls/index.m3u8?audio=1&cast=t');
    const session = {
      token: 'new',
      contentType: 'application/vnd.apple.mpegurl',
      decision: { streamUrl: '/api/media/8/hls/index.m3u8', durationSec: 2600 },
      subtitles: [{ url: '/api/subtitles/1', label: 'English', language: 'en' }, { url: '/api/subtitles/2', label: 'Nederlands', language: 'nl' }],
      item: { kind: 'episode', id: 12, fileId: 8, title: 'The Show', subtitle: 'S01E02 — Two', posterPath: '/p.jpg', resumeAt: 120 },
    };
    const request = loadRequestFor(session, { base: 'https://s.example', at: 120, style: castStyle(DEFAULT_TV_STYLE), subtitleLanguage: 'nl', audioIndex: 2 });
    expect(request.currentTime).toBe(120);
    expect(request.activeTrackIds).toEqual([2]);
    expect(request.media.contentId).toBe('https://s.example/api/media/8/hls/index.m3u8?cast=new');
    expect(request.media.metadata).toMatchObject({ title: 'The Show', subtitle: 'S01E02 — Two', images: [{ url: 'https://s.example/api/images/w342/p.jpg?cast=new' }] });
    expect(request.media.customData.vidalune).toEqual({ progressUrl: 'https://s.example/api/cast/progress?cast=new', offset: 0, durationSec: 2600, fileId: 8, item: { kind: 'episode', id: 12 }, audioIndex: 2 });
    expect(request.media.tracks[1]).toMatchObject({ trackId: 2, trackContentId: 'https://s.example/api/subtitles/2?cast=new', language: 'nl' });
    // The TV saves progress for it with the new token, as for a title a sender loaded.
    expect(progressTarget(request.media.customData)).toEqual({ url: 'https://s.example/api/cast/progress?cast=new', offset: 0, durationSec: 2600 });
    expect(loadRequestFor(session, { base: 'https://s.example' }).activeTrackIds).toEqual([]);
  });

  it('speaks Dutch on a Dutch TV and English elsewhere', () => {
    expect(words('nl-NL').skipIntro).toBe('Intro overslaan');
    expect(words('nl-NL').nextIn.replace('{n}', '8')).toBe('Volgende aflevering over 8 s');
    expect(words('en-US').skipIntro).toBe('Skip intro');
    expect(words(undefined).playNow).toBe('Play now');
  });
});

describe('playing at home over the home network', () => {
  const from = 'https://abc.media.vidalune.com:32400';
  const to = 'https://abc-home.media.vidalune.com:32400';
  const load = () => ({
    media: {
      contentId: `${from}/api/media/5/hls/index.m3u8?cast=t`,
      contentType: 'application/vnd.apple.mpegurl',
      tracks: [{ trackId: 1, trackContentId: `${from}/api/media/5/subtitles/emb-2.vtt?cast=t` }],
      metadata: { images: [{ url: `${from}/api/images/x.jpg?cast=t` }, { url: 'https://image.tmdb.org/t/p/w780/y.jpg' }] },
      customData: { vidalune: { progressUrl: `${from}/api/cast/progress?cast=t`, home: { from, to } } },
    },
  });

  it('moves every address of the title to the home name when it answers', async () => {
    const request = await preferHome(load(), async () => true);
    expect(request.media.contentId).toBe(`${to}/api/media/5/hls/index.m3u8?cast=t`);
    expect(request.media.tracks[0]!.trackContentId).toBe(`${to}/api/media/5/subtitles/emb-2.vtt?cast=t`);
    expect(request.media.metadata.images.map((i) => i.url)).toEqual([`${to}/api/images/x.jpg?cast=t`, 'https://image.tmdb.org/t/p/w780/y.jpg']);
    expect(request.media.customData.vidalune.progressUrl).toBe(`${to}/api/cast/progress?cast=t`);
  });

  it('keeps the public address when the home name does not answer, or there is none', async () => {
    expect((await preferHome(load(), async () => false)).media.contentId.startsWith(from)).toBe(true);
    const without = load();
    delete (without.media.customData.vidalune as { home?: unknown }).home;
    let asked = false;
    expect((await preferHome(without, async () => (asked = true))).media.contentId.startsWith(from)).toBe(true);
    expect(asked).toBe(false);
  });

  it('takes only https addresses', () => {
    expect(homeOf({ vidalune: { home: { from, to } } })).toEqual({ from, to });
    expect(homeOf({ vidalune: { home: { from, to: 'http://192.168.1.2:32400' } } })).toBeNull();
    expect(homeOf({ vidalune: { home: { from, to: 'javascript:alert(1)' } } })).toBeNull();
    expect(homeOf({ vidalune: { home: { from, to: from } } })).toBeNull();
    expect(homeOf(null)).toBeNull();
  });

  it('does not touch an address that only begins like the public one', () => {
    expect(rewrite(`${from}0/x`, from, to)).toBe(`${from}0/x`);
    expect(rewrite(`${from}/x`, from, to)).toBe(`${to}/x`);
  });

  it('asks the home name once in a while, and gives up after a short wait', async () => {
    let calls = 0;
    let now = 0;
    const check = homeChecker(async (url) => {
      calls += 1;
      expect(url).toBe(`${to}/api/server/direct/health`);
    }, () => now);
    expect(await check(to)).toBe(true);
    expect(await check(to)).toBe(true);
    expect(calls).toBe(1);
    now += HOME_REMEMBER_MS + 1;
    await check(to);
    expect(calls).toBe(2);
    const failing = homeChecker(async () => { throw new TypeError('dns'); });
    expect(await failing(to)).toBe(false);
    vi.useFakeTimers();
    try {
      const hanging = homeChecker((_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
      const answer = hanging(to);
      await vi.advanceTimersByTimeAsync(HOME_CHECK_MS);
      expect(await answer).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('music on the cast player', () => {
  it('knows a music track from its customData, and nothing else', async () => {
    const { musicOf, musicWords, nextLine } = await import('../web/cast/music.js');
    const music = musicOf({ vidalune: { kind: 'music', title: 'Neon Tides', artist: 'Lunar Avenue', album: 'Neon Tides', cover: 'https://x.media.vidalune.com/api/music/albums/1/cover?cast=t', next: { title: 'Paper Satellites', artist: 'Lunar Avenue' } } });
    expect(music).toMatchObject({ title: 'Neon Tides', artist: 'Lunar Avenue', cover: expect.stringMatching(/^https:/) });
    expect(nextLine(music, musicWords('nl-NL'))).toBe('Volgende: Paper Satellites · Lunar Avenue');
    expect(musicWords('en').nowPlaying).toBe('Now playing');
    expect(musicOf({ vidalune: { fileId: 3 } })).toBeNull();
    expect(musicOf(null)).toBeNull();
    // Only an https cover is shown.
    expect(musicOf({ vidalune: { kind: 'music', title: 'x', cover: 'javascript:alert(1)' } })?.cover).toBe('');
  });

  it('has its own screen on the page and the receiver uses it', () => {
    const page = fs.readFileSync(new URL('../web/cast/index.html', import.meta.url), 'utf8');
    const receiver = fs.readFileSync(new URL('../web/cast/receiver.js', import.meta.url), 'utf8');
    for (const id of ['music', 'music-cover', 'music-title', 'music-artist', 'music-played', 'music-next']) expect(page).toContain(`id="${id}"`);
    expect(receiver).toContain("from './music.js'");
  });
});

describe('the original Dolby track on the TV', () => {
  const plain = 'https://s.example/api/media/5/hls/index.m3u8?audio=1&ch=2&cast=t';
  const url = 'https://s.example/api/media/5/hls/index.m3u8?audio=1&copy=1&cast=t';
  const load = (dolby: unknown = { url, codec: 'eac3' }) => ({ media: { contentId: plain, customData: { vidalune: { dolby } } } as { contentId: string; contentUrl?: string } });

  it('is taken only when the TV says it plays it; senders keep recognising the title', () => {
    const request = load();
    const taken = takeDolby(request, (codec) => codec === 'eac3');
    expect(request.media).toMatchObject({ contentId: plain, contentUrl: url });
    expect(taken).toMatchObject({ plain, loaded: false, seconds: 0 });
    const other = load();
    expect(takeDolby(other, () => false)).toBeNull();
    expect(other.media.contentUrl).toBeUndefined();
    expect(takeDolby(load(null), () => true)).toBeNull();
    expect(takeDolby({}, () => true)).toBeNull();
  });

  it('only from the server the title comes from, and only for the formats it knows', () => {
    expect(dolbyOf(load().media)).toEqual({ url, codec: 'eac3' });
    expect(dolbyOf(load({ url: 'https://evil.example/x.m3u8', codec: 'eac3' }).media)).toBeNull();
    expect(dolbyOf(load({ url: 'javascript:alert(1)', codec: 'eac3' }).media)).toBeNull();
    for (const codec of ['dts', 'constructor', undefined]) expect(dolbyOf(load({ url, codec }).media)).toBeNull();
  });

  it('asks Google\u2019s framework, and the browser when it can tell', () => {
    const asked: unknown[] = [];
    const context = (ok: boolean) => ({ canDisplayType: (...args: unknown[]) => (asked.push(args), ok) });
    expect(playsDolby('eac3', context(true))).toBe(true);
    expect(playsDolby('ac3', context(true), { isTypeSupported: (t: string) => t === 'audio/mp4; codecs="ac-3"' })).toBe(true);
    expect(asked).toEqual([['audio/mp4', 'ec-3'], ['audio/mp4', 'ac-3']]);
    expect(playsDolby('eac3', context(false))).toBe(false);
    expect(playsDolby('eac3', context(true), { isTypeSupported: () => false })).toBe(false);
    expect(playsDolby('dts', context(true))).toBe(false);
    // An older framework without the question, or one that throws: the converted audio.
    expect(playsDolby('eac3', {})).toBe(false);
    expect(playsDolby('eac3', { canDisplayType: () => { throw new Error('no'); } })).toBe(false);
  });

  it('goes back to the converted audio on an error, and blames Dolby only when it never played', () => {
    expect(dolbyError({ detailedErrorCode: 104 }, false)).toEqual({ back: true, refuse: true });
    expect(dolbyError(undefined, false)).toEqual({ back: true, refuse: true });
    // The connection, or an error after it played for a while.
    expect(dolbyError({ detailedErrorCode: 301 }, false)).toEqual({ back: true, refuse: false });
    expect(dolbyError({ detailedErrorCode: 104 }, true)).toEqual({ back: true, refuse: false });
    // Another title being loaded, a subtitle, or something the framework solves itself.
    for (const event of [{ detailedErrorCode: 904 }, { detailedErrorCode: 600 }, { detailedErrorCode: 104, severity: 1 }]) expect(dolbyError(event, false)).toEqual({ back: false, refuse: false });
  });

  it('is not tried again for a week on a TV where it failed', () => {
    const kept = new Map<string, string>();
    let now = 1_000;
    const memory = refusals({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) }, () => now);
    expect(memory.active()).toBe(false);
    memory.remember();
    expect(memory.active()).toBe(true);
    now += REFUSED_FOR_MS;
    expect(memory.active()).toBe(false);
    const broken = refusals({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    broken.remember();
    expect(broken.active()).toBe(false);
  });

  it('comes along when the TV starts the next episode itself', () => {
    const session = { token: 'new', contentType: 'application/vnd.apple.mpegurl', decision: { streamUrl: '/api/media/8/hls/index.m3u8?audio=1&ch=2', durationSec: 60 }, subtitles: [], dolby: { streamUrl: '/api/media/8/hls/index.m3u8?audio=1&copy=1', codec: 'ac3' } };
    const request = loadRequestFor(session, { base: 'https://s.example' });
    expect(dolbyOf(request.media)).toEqual({ url: 'https://s.example/api/media/8/hls/index.m3u8?audio=1&copy=1&cast=new', codec: 'ac3' });
    expect(dolbyOf(loadRequestFor({ ...session, dolby: null }, { base: 'https://s.example' }).media)).toBeNull();
  });
});
