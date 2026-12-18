/**
 * Music on one device, controlled from another (like a speaker you pick in a music app): every
 * Vidalune player (website, phone, TV app) of a profile tells the server what it plays, and waits
 * for commands. Another device of the same profile sees "Playing on Living room TV" and can pause,
 * skip, seek, or move the music to itself or a third device.
 *
 * Kept in memory only: a device that stops asking is gone after a minute, and a restart of the
 * server forgets them all (they come back at their next question, a few seconds later).
 */

export type RemoteKind = 'web' | 'phone' | 'tablet' | 'tv';

/** What a device plays, as it last told the server. */
export interface RemoteState {
  /** The track playing, as the music API gave it (the device's own copy). */
  track: RemoteTrack | null;
  playing: boolean;
  /** Seconds into the track at `at` (ms since the epoch, the server's clock). */
  position: number;
  duration: number;
  at: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  /** The next few tracks, to show "Next: …". */
  upNext: RemoteTrack[];
  volume: number | null;
}

export interface RemoteTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  albumId: number;
  cover: string | null;
  durationSec: number | null;
  [key: string]: unknown;
}

/** What one device asks another to do. `take` hands the music over: the target plays it from there. */
export type RemoteCommand =
  | { type: 'toggle' | 'play' | 'pause' | 'next' | 'previous' | 'shuffle' | 'repeat' | 'stop' }
  | { type: 'seek'; position: number }
  | { type: 'volume'; volume: number }
  /** Hand the music over to device `to`: this device sends it a `take` with its whole queue, then stops. */
  | { type: 'give'; to: string }
  | { type: 'enqueue'; tracks: RemoteTrack[]; next: boolean }
  | { type: 'take'; tracks: RemoteTrack[]; index: number; position: number; playing: boolean; shuffle: boolean; repeat: 'off' | 'all' | 'one' };

export interface RemoteDevice {
  id: string;
  name: string;
  kind: RemoteKind;
  state: RemoteState | null;
  seenAt: number;
}

/** A device that has not asked for this long is gone (it asks at least every WAIT_MS). */
export const GONE_AFTER_MS = 60_000;
/** How long a question waits for something new before it answers anyway. */
export const WAIT_MS = 20_000;
/** At most this many devices per profile (a household's phones, computers and TVs). */
export const MAX_DEVICES = 20;
/** Commands waiting for a device that does not come to fetch them. */
const MAX_PENDING = 20;

interface Waiter {
  deviceId: string;
  since: number;
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Room {
  devices: Map<string, RemoteDevice>;
  commands: Map<string, { command: RemoteCommand; from: string }[]>;
  version: number;
  waiters: Set<Waiter>;
}

export interface RemoteView {
  version: number;
  /** The server's clock: with a state's `at` it says how long ago the device said where it was. */
  now: number;
  devices: (Omit<RemoteDevice, 'seenAt'> & { self: boolean })[];
  commands: { command: RemoteCommand; from: string }[];
}

export class MusicRemote {
  private rooms = new Map<number, Room>();

  constructor(private readonly now: () => number = Date.now) {}

  private room(userId: number): Room {
    let room = this.rooms.get(userId);
    if (!room) {
      room = { devices: new Map(), commands: new Map(), version: 1, waiters: new Set() };
      this.rooms.set(userId, room);
    }
    return room;
  }

  /** Something changed: everyone waiting in this room answers now. */
  private changed(room: Room): void {
    room.version++;
    for (const w of [...room.waiters]) w.resolve();
  }

  /** Devices that stopped asking leave the room (and the others hear about it). */
  private prune(room: Room): void {
    const cutoff = this.now() - GONE_AFTER_MS;
    let gone = false;
    for (const [id, d] of room.devices) {
      if (d.seenAt < cutoff) {
        room.devices.delete(id);
        room.commands.delete(id);
        gone = true;
      }
    }
    if (gone) this.changed(room);
  }

  /**
   * A device says who it is and what it plays (null: nothing). Returns false when the profile already
   * has the most devices (an unknown one is not added).
   */
  report(userId: number, device: { id: string; name: string; kind: RemoteKind; state: Omit<RemoteState, 'at'> | null }): boolean {
    const room = this.room(userId);
    this.prune(room);
    const before = room.devices.get(device.id);
    if (!before && room.devices.size >= MAX_DEVICES) return false;
    const state: RemoteState | null = device.state ? { ...device.state, at: this.now() } : null;
    room.devices.set(device.id, { id: device.id, name: device.name, kind: device.kind, state, seenAt: this.now() });
    if (!before || before.name !== device.name || !sameState(before.state, state)) this.changed(room);
    return true;
  }

  /** The device leaves (the page or app closes). */
  leave(userId: number, deviceId: string): void {
    const room = this.rooms.get(userId);
    if (!room?.devices.delete(deviceId)) return;
    room.commands.delete(deviceId);
    this.changed(room);
  }

  /** Sends a command to a device of the same profile; false when that device is not there. */
  send(userId: number, from: string, target: string, command: RemoteCommand): boolean {
    const room = this.rooms.get(userId);
    if (!room) return false;
    this.prune(room);
    if (!room.devices.has(target)) return false;
    const queue = room.commands.get(target) ?? [];
    queue.push({ command, from });
    room.commands.set(target, queue.slice(-MAX_PENDING));
    this.changed(room);
    return true;
  }

  /** What the room looks like for one device, taking the commands that wait for it. */
  view(userId: number, deviceId: string): RemoteView {
    const room = this.room(userId);
    this.prune(room);
    const device = room.devices.get(deviceId);
    if (device) device.seenAt = this.now();
    const commands = room.commands.get(deviceId) ?? [];
    room.commands.delete(deviceId);
    return {
      version: room.version,
      now: this.now(),
      devices: [...room.devices.values()].map(({ seenAt: _seen, ...d }) => ({ ...d, self: d.id === deviceId })),
      commands,
    };
  }

  /**
   * Waits until the room changed after `since` (or a command waits for this device), at most
   * `waitMs`, then answers with the room. `cancelled` ends the wait early (the question was closed).
   */
  async wait(userId: number, deviceId: string, since: number, waitMs = WAIT_MS, cancelled?: Promise<void>): Promise<RemoteView> {
    const room = this.room(userId);
    if (room.version <= since && !room.commands.get(deviceId)?.length) {
      await new Promise<void>((resolve) => {
        const waiter: Waiter = {
          deviceId,
          since,
          resolve: () => {
            clearTimeout(waiter.timer);
            room.waiters.delete(waiter);
            resolve();
          },
          timer: setTimeout(() => waiter.resolve(), waitMs),
        };
        room.waiters.add(waiter);
        void cancelled?.then(() => waiter.resolve());
      });
    }
    return this.view(userId, deviceId);
  }

  /** Answers every question that waits (the server stops). */
  close(): void {
    for (const room of this.rooms.values()) for (const w of [...room.waiters]) w.resolve();
  }
}

/** The same thing playing, still on track: no need to tell everyone (the time runs on by itself). */
function sameState(a: RemoteState | null, b: RemoteState | null): boolean {
  if (!a || !b) return a === b;
  if (a.track?.id !== b.track?.id || a.playing !== b.playing || a.shuffle !== b.shuffle || a.repeat !== b.repeat || a.volume !== b.volume) return false;
  if (a.upNext.map((t) => t.id).join() !== b.upNext.map((t) => t.id).join()) return false;
  // Where it would be by now if it simply played on; a seek moves it away from there.
  const expected = a.playing ? a.position + (b.at - a.at) / 1000 : a.position;
  return Math.abs(expected - b.position) < 3;
}
