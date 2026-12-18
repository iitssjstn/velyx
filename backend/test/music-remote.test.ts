import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { GONE_AFTER_MS, MAX_DEVICES, MusicRemote, type RemoteState } from '../src/services/music-remote.js';

const track = { id: 7, title: 'Neon Tides', artist: 'Lunar Avenue', album: 'Neon Tides', albumId: 3, cover: null, durationSec: 255, number: 1, favorite: false };
const playing = (over: Partial<RemoteState> = {}): Omit<RemoteState, 'at'> & { at?: number } => ({ track, playing: true, position: 10, duration: 255, shuffle: false, repeat: 'off', upNext: [], volume: null, ...over });

describe('music remote (the rooms)', () => {
  it('shows a device to the others and hands commands to it once', () => {
    const remote = new MusicRemote();
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'Living room', kind: 'tv', state: playing() as RemoteState });
    remote.report(1, { id: 'phone-bbbbbbbb', name: 'Pixel', kind: 'phone', state: null });
    const fromPhone = remote.view(1, 'phone-bbbbbbbb');
    expect(fromPhone.devices.map((d) => [d.name, d.self])).toEqual([['Living room', false], ['Pixel', true]]);
    expect(fromPhone.devices[0]!.state?.track?.title).toBe('Neon Tides');
    expect(remote.send(1, 'phone-bbbbbbbb', 'tv-aaaaaaaa', { type: 'pause' })).toBe(true);
    expect(remote.view(1, 'tv-aaaaaaaa').commands).toEqual([{ command: { type: 'pause' }, from: 'phone-bbbbbbbb' }]);
    expect(remote.view(1, 'tv-aaaaaaaa').commands).toEqual([]);
    // Another profile sees nothing and cannot reach it.
    expect(remote.view(2, 'other-cccccccc').devices.filter((d) => !d.self)).toEqual([]);
    expect(remote.send(2, 'other-cccccccc', 'tv-aaaaaaaa', { type: 'pause' })).toBe(false);
  });

  it('forgets a device that stopped asking', () => {
    let now = 1_000_000;
    const remote = new MusicRemote(() => now);
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'TV', kind: 'tv', state: null });
    now += GONE_AFTER_MS + 1;
    expect(remote.view(1, 'phone-bbbbbbbb').devices).toEqual([]);
    expect(remote.send(1, 'phone-bbbbbbbb', 'tv-aaaaaaaa', { type: 'next' })).toBe(false);
  });

  it('does not wake everyone while a track simply plays on, but does on a seek', () => {
    let now = 1_000_000;
    const remote = new MusicRemote(() => now);
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'TV', kind: 'tv', state: playing({ position: 10 }) as RemoteState });
    const v = remote.view(1, 'tv-aaaaaaaa').version;
    now += 5000;
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'TV', kind: 'tv', state: playing({ position: 15 }) as RemoteState });
    expect(remote.view(1, 'tv-aaaaaaaa').version).toBe(v);
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'TV', kind: 'tv', state: playing({ position: 120 }) as RemoteState });
    expect(remote.view(1, 'tv-aaaaaaaa').version).toBe(v + 1);
  });

  it('answers a waiting question as soon as a command comes', async () => {
    const remote = new MusicRemote();
    remote.report(1, { id: 'tv-aaaaaaaa', name: 'TV', kind: 'tv', state: null });
    const since = remote.view(1, 'tv-aaaaaaaa').version;
    const waiting = remote.wait(1, 'tv-aaaaaaaa', since, 5000);
    remote.send(1, 'phone-bbbbbbbb', 'tv-aaaaaaaa', { type: 'seek', position: 60 });
    const view = await waiting;
    expect(view.commands).toEqual([{ command: { type: 'seek', position: 60 }, from: 'phone-bbbbbbbb' }]);
  });

  it('takes at most so many devices per profile', () => {
    const remote = new MusicRemote();
    for (let i = 0; i < MAX_DEVICES; i++) expect(remote.report(1, { id: `device-${String(i).padStart(4, '0')}`, name: `D${i}`, kind: 'web', state: null })).toBe(true);
    expect(remote.report(1, { id: 'device-extra000', name: 'More', kind: 'web', state: null })).toBe(false);
    // One that is already there still reports.
    expect(remote.report(1, { id: 'device-0000', name: 'D0', kind: 'web', state: null })).toBe(true);
  });
});

describe('music remote (the API)', () => {
  let env: TestEnv;
  let admin: string;
  let other: string;
  beforeAll(async () => {
    env = await createTestEnv();
    admin = await setupAdmin(env.app);
    other = (await createUser(env.app, admin, 'other')).cookie;
  });
  afterAll(async () => env.cleanup());

  const post = (cookie: string, url: string, payload: unknown) => env.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as object });

  it('lets one device control another of the same profile', async () => {
    expect((await post(admin, '/api/music/remote/device', { id: 'tv-aaaaaaaa', name: 'Living room', kind: 'tv', state: playing() })).statusCode).toBe(200);
    expect((await post(admin, '/api/music/remote/device', { id: 'web-bbbbbbbb', name: 'Chrome on Windows', kind: 'web', state: null })).statusCode).toBe(200);
    const list = await env.app.inject({ method: 'GET', url: '/api/music/remote?device=web-bbbbbbbb', headers: { cookie: admin } });
    expect(list.statusCode).toBe(200);
    const tv = list.json().devices.find((d: { id: string }) => d.id === 'tv-aaaaaaaa');
    expect(tv).toMatchObject({ name: 'Living room', kind: 'tv', self: false, state: { playing: true, track: { title: 'Neon Tides', number: 1 } } });

    expect((await post(admin, '/api/music/remote/command', { from: 'web-bbbbbbbb', target: 'tv-aaaaaaaa', command: { type: 'take', tracks: [track], index: 0, position: 30, playing: true, shuffle: false, repeat: 'all' } })).statusCode).toBe(200);
    // The TV's waiting question answers with the command right away.
    const since = list.json().version;
    const tvView = await env.app.inject({ method: 'GET', url: `/api/music/remote?device=tv-aaaaaaaa&since=${since}`, headers: { cookie: admin } });
    expect(tvView.json().commands[0].command).toMatchObject({ type: 'take', position: 30, repeat: 'all' });
  });

  it('keeps profiles apart and checks what comes in', async () => {
    const otherList = await env.app.inject({ method: 'GET', url: '/api/music/remote?device=web-dddddddd', headers: { cookie: other } });
    expect(otherList.json().devices.some((d: { id: string }) => d.id === 'tv-aaaaaaaa')).toBe(false);
    expect((await post(other, '/api/music/remote/command', { from: 'web-dddddddd', target: 'tv-aaaaaaaa', command: { type: 'pause' } })).statusCode).toBe(404);
    expect((await post(admin, '/api/music/remote/command', { from: 'web-bbbbbbbb', target: 'tv-aaaaaaaa', command: { type: 'explode' } })).statusCode).toBe(400);
    expect((await post(admin, '/api/music/remote/device', { id: 'x', name: 'Short id', kind: 'tv', state: null })).statusCode).toBe(400);
    expect((await post(admin, '/api/music/remote/device', { id: 'tv-aaaaaaaa', name: 'TV', kind: 'fridge', state: null })).statusCode).toBe(400);
    expect((await env.app.inject({ method: 'GET', url: '/api/music/remote?device=web-bbbbbbbb' })).statusCode).toBe(401);
  });

  it('forgets a device that leaves', async () => {
    expect((await post(admin, '/api/music/remote/leave', { id: 'tv-aaaaaaaa' })).statusCode).toBe(200);
    expect((await post(admin, '/api/music/remote/command', { from: 'web-bbbbbbbb', target: 'tv-aaaaaaaa', command: { type: 'next' } })).statusCode).toBe(404);
  });
});
