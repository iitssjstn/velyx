import type { MusicTrack, QueueState } from './music';

/**
 * Music on one device, controlled from another (the same file is in frontend/ and app/). Every
 * player tells the server what it plays and waits for commands; the others of the same profile see
 * it ("Playing on Living room TV") and can pause, skip, seek, or move the music to another device.
 */

export type RemoteKind = 'web' | 'phone' | 'tablet' | 'tv';
export type Repeat = 'off' | 'all' | 'one';

export interface RemoteState {
  track: MusicTrack | null;
  playing: boolean;
  position: number;
  duration: number;
  /** When the device said this (the server's clock). */
  at: number;
  shuffle: boolean;
  repeat: Repeat;
  upNext: MusicTrack[];
  volume: number | null;
}

export type RemoteCommand =
  | { type: 'toggle' | 'play' | 'pause' | 'next' | 'previous' | 'shuffle' | 'repeat' | 'stop' }
  | { type: 'seek'; position: number }
  | { type: 'volume'; volume: number }
  | { type: 'give'; to: string }
  | { type: 'enqueue'; tracks: MusicTrack[]; next: boolean }
  | { type: 'take'; tracks: MusicTrack[]; index: number; position: number; playing: boolean; shuffle: boolean; repeat: Repeat };

export interface RemoteDevice {
  id: string;
  name: string;
  kind: RemoteKind;
  state: RemoteState | null;
  self: boolean;
}

export interface RemoteView {
  version: number;
  now: number;
  devices: RemoteDevice[];
  commands: { command: RemoteCommand; from: string }[];
}

interface Http {
  get<T>(url: string): Promise<T>;
  post<T>(url: string, body?: unknown): Promise<T>;
}

/** The longest a queue can be when it moves to another device. */
export const TAKE_MAX = 500;
/** While music plays, where it is is told again this often (others see the time run on meanwhile). */
export const REPORT_EVERY_MS = 15_000;

export function remoteApi(api: Http) {
  return {
    report: (device: { id: string; name: string; kind: RemoteKind; state: Omit<RemoteState, 'at'> | null }) => api.post<{ ok: true }>('/api/music/remote/device', device),
    leave: (id: string) => api.post<{ ok: true }>('/api/music/remote/leave', { id }),
    /** With `since`, waits (at most `wait` seconds) until something changed. */
    view: (device: string, since = 0, wait?: number) =>
      api.get<RemoteView>(`/api/music/remote?device=${encodeURIComponent(device)}${since ? `&since=${since}` : ''}${since && wait ? `&wait=${wait}` : ''}`),
    command: (from: string, target: string, command: RemoteCommand) => api.post<{ ok: true }>('/api/music/remote/command', { from, target, command }),
  };
}

/** A new id for this device (letters and digits, kept by the caller). */
export function newDeviceId(random: () => number = Math.random): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 20; i++) id += chars[Math.floor(random() * chars.length)];
  return id;
}

/** A track as it goes to the server (a copy: the queue's own objects stay this device's). */
const lean = (track: MusicTrack): MusicTrack => ({ ...track });

/** What this device plays, as it tells the others. */
export function remoteState(queue: QueueState, playing: boolean, position: number, duration: number, volume: number | null): Omit<RemoteState, 'at'> | null {
  const track = queue.tracks[queue.index];
  if (!track) return null;
  return {
    track: lean(track),
    playing,
    position: Math.max(0, Math.min(position, 86_400)),
    duration: Math.max(0, Math.min(duration || track.durationSec || 0, 86_400)),
    shuffle: queue.shuffle,
    repeat: queue.repeat,
    upNext: queue.tracks.slice(queue.index + 1, queue.index + 6).map(lean),
    volume,
  };
}

/** A key that changes when what others see changes (not while the time simply runs on). */
export function stateKey(state: Omit<RemoteState, 'at'> | null): string {
  if (!state) return '';
  return [state.track?.id, state.playing, state.shuffle, state.repeat, state.volume, state.upNext.map((t) => t.id).join('.')].join('|');
}

/** Hands this device's queue to another one: at most TAKE_MAX tracks, around the one playing. */
export function takeCommand(queue: QueueState, position: number, playing: boolean): Extract<RemoteCommand, { type: 'take' }> | null {
  if (queue.index < 0 || !queue.tracks[queue.index]) return null;
  const from = Math.max(0, Math.min(queue.index - 50, queue.tracks.length - TAKE_MAX));
  const tracks = queue.tracks.slice(from, from + TAKE_MAX).map(lean);
  return { type: 'take', tracks, index: queue.index - from, position: Math.max(0, position), playing, shuffle: queue.shuffle, repeat: queue.repeat };
}

/** The queue a device plays after a `take` (the order as it was; shuffle only for what is added later). */
export function queueFromTake(take: Extract<RemoteCommand, { type: 'take' }>): QueueState {
  const tracks = take.tracks.filter((t) => t.playable !== false);
  const current = take.tracks[take.index];
  const index = Math.max(0, current ? tracks.indexOf(current) : 0);
  return { tracks, original: tracks, index, shuffle: take.shuffle, repeat: take.repeat };
}

/**
 * Where the other device is now: where it said it was, plus the time since (while it plays).
 * `serverNow`/`receivedAt`: the server's clock in the answer and when this device got that answer.
 */
export function livePosition(state: RemoteState, serverNow: number, receivedAt: number, localNow: number): number {
  if (!state.playing) return state.position;
  const elapsed = Math.max(0, serverNow - state.at) + Math.max(0, localNow - receivedAt);
  const position = state.position + elapsed / 1000;
  return state.duration > 0 ? Math.min(position, state.duration) : position;
}

/** The device being controlled: the one picked, or else (when nothing plays here) one that plays. */
export function controlled(devices: RemoteDevice[], picked: string | null, localActive: boolean): RemoteDevice | null {
  if (picked === 'local') return null;
  const others = devices.filter((d) => !d.self);
  if (picked) return others.find((d) => d.id === picked) ?? null;
  if (localActive) return null;
  return others.find((d) => d.state?.playing) ?? null;
}

/**
 * What tapping a device in the list does. Here: back to this device (and the music comes along when
 * it plays elsewhere). Another device: the music that plays (here, or on the device controlled now)
 * moves there; with nothing playing, that device is controlled from here.
 */
export function tapDevice(device: RemoteDevice, current: RemoteDevice | null, localHas: boolean): 'local' | 'pull' | 'move' | 'hand' | 'control' {
  if (device.self) return current?.state?.track ? 'pull' : 'local';
  if (current && current.id !== device.id && current.state?.track) return 'hand';
  if (!current && localHas) return 'move';
  return 'control';
}

/** A name for a browser: "Chrome on Windows" (what the person sees in the list of devices). */
export function browserName(userAgent: string, on: (browser: string, os: string) => string): string {
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Android/.test(ua)
          ? 'Android'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return os ? on(browser, os) : browser;
}

/** After a failed question: wait a little longer each time, at most half a minute. */
export function retryDelay(failures: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
}

export interface RemoteLinkOptions {
  api: Http;
  id: string;
  name: string;
  kind: RemoteKind;
  /** Seconds a question waits at most (the app's requests give up after 15). */
  waitSec: number;
  onView: (view: RemoteView, receivedAt: number) => void;
  onCommand: (command: RemoteCommand, from: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * This device's line to the others: it says what it plays (when that changes, and every 15 s while
 * it plays), and keeps a question open at the server that answers as soon as something changes or a
 * command comes. Stops with stop().
 */
export class RemoteLink {
  private remote;
  private running = false;
  private version = 0;
  private lastKey: string | null = null;
  private lastSent = 0;
  private sentPosition: { position: number; at: number; playing: boolean } | null = null;
  private state: Omit<RemoteState, 'at'> | null = null;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: RemoteLinkOptions) {
    this.remote = remoteApi(opts.api);
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get deviceId(): string {
    return this.opts.id;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(leave = true): void {
    if (!this.running) return;
    this.running = false;
    if (leave) void this.remote.leave(this.opts.id).catch(() => undefined);
  }

  /** What this device plays now; told to the server when it matters (or `force`). */
  update(state: Omit<RemoteState, 'at'> | null, force = false): void {
    this.state = state;
    const key = stateKey(state);
    const due = !!state?.playing && this.now() - this.lastSent >= REPORT_EVERY_MS;
    // A seek: no longer where it would be if it had simply played on.
    const sent = this.sentPosition;
    const expected = sent ? sent.position + (sent.playing ? (this.now() - sent.at) / 1000 : 0) : 0;
    const jumped = !!state && !!sent && Math.abs(expected - state.position) > 2;
    if (!force && key === this.lastKey && !due && !jumped) return;
    this.lastKey = key;
    void this.report();
  }

  private report(): Promise<unknown> {
    this.lastSent = this.now();
    this.sentPosition = this.state ? { position: this.state.position, at: this.now(), playing: this.state.playing } : null;
    return this.remote.report({ id: this.opts.id, name: this.opts.name, kind: this.opts.kind, state: this.state }).catch(() => {
      this.lastKey = null;
    });
  }

  send(target: string, command: RemoteCommand): Promise<unknown> {
    return this.remote.command(this.opts.id, target, command);
  }

  private async loop(): Promise<void> {
    let failures = 0;
    await this.report();
    while (this.running) {
      try {
        const view = await this.remote.view(this.opts.id, this.version, this.opts.waitSec);
        if (!this.running) return;
        failures = 0;
        const known = view.devices.some((d) => d.self);
        this.version = view.version;
        this.opts.onView(view, this.now());
        for (const { command, from } of view.commands) this.opts.onCommand(command, from);
        // The server forgot this device (it restarted, or this device was away a while): say it again.
        if (!known) await this.report();
      } catch {
        if (!this.running) return;
        failures++;
        this.version = 0;
        await this.sleep(retryDelay(failures));
      }
    }
  }
}
