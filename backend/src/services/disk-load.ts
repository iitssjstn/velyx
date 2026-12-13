import fs from 'node:fs';

/**
 * How busy the computer's own disks are, for the dashboard: read from /proc/diskstats (Linux, also
 * inside Docker, where it shows the whole machine). Network shares (a NAS) are not disks of this
 * computer and are not counted. Elsewhere (Windows, macOS) there is nothing to show.
 */

export interface DiskCounters {
  /** Sectors read and written (512 bytes each, whatever the disk's own sector size). */
  readSectors: number;
  writeSectors: number;
  /** Milliseconds the disk was busy. */
  busyMs: number;
}

export interface DiskLoad {
  /** The busiest disk's share of the time it was busy (0–100). */
  busy: number;
  readBytesPerSec: number;
  writeBytesPerSec: number;
}

/** Whole disks only: partitions, loop devices, RAM disks and device-mapper volumes would count twice or not at all. */
const WHOLE_DISK = /^(?:(?:sd|vd|hd|xvd)[a-z]+|nvme\d+n\d+|mmcblk\d+)$/;

export function parseDiskstats(text: string): Map<string, DiskCounters> {
  const disks = new Map<string, DiskCounters>();
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 14 || !WHOLE_DISK.test(f[2]!)) continue;
    const readSectors = Number(f[5]);
    const writeSectors = Number(f[9]);
    const busyMs = Number(f[12]);
    if ([readSectors, writeSectors, busyMs].every(Number.isFinite)) disks.set(f[2]!, { readSectors, writeSectors, busyMs });
  }
  return disks;
}

/** The load between two readings `elapsedMs` apart; null without disks or time between them. */
export function diskLoad(before: Map<string, DiskCounters>, after: Map<string, DiskCounters>, elapsedMs: number): DiskLoad | null {
  if (elapsedMs <= 0) return null;
  let busy = 0;
  let read = 0;
  let write = 0;
  let seen = false;
  for (const [name, now] of after) {
    const was = before.get(name);
    if (!was) continue;
    seen = true;
    // A counter that went back (a disk replaced, the machine restarted) is left out.
    busy = Math.max(busy, Math.max(0, now.busyMs - was.busyMs) / elapsedMs);
    read += Math.max(0, now.readSectors - was.readSectors) * 512;
    write += Math.max(0, now.writeSectors - was.writeSectors) * 512;
  }
  if (!seen) return null;
  const perSec = 1000 / elapsedMs;
  return { busy: Math.round(Math.min(1, busy) * 1000) / 10, readBytesPerSec: Math.round(read * perSec), writeBytesPerSec: Math.round(write * perSec) };
}

/** Disk load between two calls (like the CPU on the dashboard); null where /proc/diskstats does not exist. */
export function diskSampler(read: () => string | null = readDiskstats, now: () => number = Date.now): () => DiskLoad | null {
  const first = read();
  let prev = first === null ? null : { disks: parseDiskstats(first), at: now() };
  return () => {
    const text = read();
    if (text === null) return null;
    const next = { disks: parseDiskstats(text), at: now() };
    const load = prev ? diskLoad(prev.disks, next.disks, next.at - prev.at) : null;
    prev = next;
    return load;
  };
}

function readDiskstats(): string | null {
  try {
    return fs.readFileSync('/proc/diskstats', 'utf8');
  } catch {
    return null;
  }
}
