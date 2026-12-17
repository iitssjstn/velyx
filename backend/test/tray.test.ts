import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTrayBridge, trayUpdate, writeTrayStatus } from '../src/services/tray.js';

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-tray-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('Windows tray program', () => {
  it('tells it how many people are watching, and keeps it up to date', () => {
    vi.useFakeTimers();
    const file = path.join(tmp(), 'status.json');
    let watching = 0;
    const stop = startTrayBridge({ statusFile: file, watching: () => watching, stop: () => {}, intervalMs: 1000 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ watching: 0 });
    watching = 2;
    vi.advanceTimersByTime(1000);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ watching: 2 });
    stop();
    watching = 5;
    vi.advanceTimersByTime(5000);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ watching: 2 });
  });

  it('tells it about a newer version, and nothing when there is none', () => {
    const file = path.join(tmp(), 'status.json');
    let update: ReturnType<typeof trayUpdate> = undefined;
    const stop = startTrayBridge({ statusFile: file, watching: () => 0, update: () => update, stop: () => {}, intervalMs: 1000 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).update).toBeUndefined();
    stop();
    update = trayUpdate({ available: true, latest: '9.9.9', url: 'https://vidalune.com/install' });
    startTrayBridge({ statusFile: file, watching: () => 0, update: () => update, stop: () => {}, intervalMs: 1000 })();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).update).toEqual({ latest: '9.9.9', url: 'https://vidalune.com/install' });
  });

  it('only passes on a link to vidalune.com over https', () => {
    const url = (u: string) => trayUpdate({ available: true, latest: '9.9.9', url: u })?.url;
    expect(url('https://vidalune.com/install')).toBe('https://vidalune.com/install');
    expect(url('https://www.vidalune.com/install')).toBe('https://www.vidalune.com/install');
    expect(url('http://vidalune.com/install')).toBeNull();
    expect(url('https://evil.example/install')).toBeNull();
    expect(url('https://vidalune.com.evil.example/')).toBeNull();
    expect(url('https://vidalune.com:8443/')).toBeNull();
  });

  it('only mentions an update that is really newer', () => {
    expect(trayUpdate({ available: false, latest: '0.1.0', url: null })).toBeUndefined();
    expect(trayUpdate({ available: true, latest: null, url: null })).toBeUndefined();
    expect(trayUpdate({ available: true, latest: '1.0.0', url: null })).toEqual({ latest: '1.0.0', url: null });
  });

  it('writes the whole file at once and leaves no half-written copy behind', () => {
    const file = path.join(tmp(), 'nested', 'status.json');
    writeTrayStatus(file, { watching: 1, updatedAt: 42 });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ watching: 1, updatedAt: 42 });
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
  });

  it('stops the server when the tray program closes its input, also when the tray program is gone', () => {
    const stdin = new PassThrough();
    const stop = vi.fn();
    startTrayBridge({ stopOnStdinEnd: true, stdin, watching: () => 0, stop });
    expect(stop).not.toHaveBeenCalled();
    stdin.end();
    return new Promise<void>((resolve) => setImmediate(() => {
      expect(stop).toHaveBeenCalledWith('input closed');
      resolve();
    }));
  });

  it('does nothing without the tray program (Docker and .deb)', () => {
    const stop = vi.fn();
    const stdin = new PassThrough();
    startTrayBridge({ stdin, watching: () => 0, stop });
    stdin.end();
    expect(stop).not.toHaveBeenCalled();
    expect(stdin.listenerCount('end')).toBe(0);
  });
});
