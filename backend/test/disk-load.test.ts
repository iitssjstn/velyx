import { describe, expect, it } from 'vitest';
import { diskLoad, diskSampler, parseDiskstats } from '../src/services/disk-load.js';

const line = (name: string, readSectors: number, writeSectors: number, busyMs: number) => `   8       0 ${name} 10 0 ${readSectors} 5 20 0 ${writeSectors} 7 0 ${busyMs} 12 0 0 0 0 0 0`;

describe('disk load', () => {
  it('reads whole disks only, not partitions, loop or device-mapper devices', () => {
    const disks = parseDiskstats([line('sda', 100, 50, 10), line('sda1', 100, 50, 10), line('nvme0n1', 1, 2, 3), line('nvme0n1p1', 1, 2, 3), line('loop0', 9, 9, 9), line('dm-0', 9, 9, 9), line('mmcblk0', 4, 4, 4), 'garbage'].join('\n'));
    expect([...disks.keys()]).toEqual(['sda', 'nvme0n1', 'mmcblk0']);
    expect(disks.get('sda')).toEqual({ readSectors: 100, writeSectors: 50, busyMs: 10 });
  });

  it('gives the busiest disk and the bytes per second between two readings', () => {
    const before = parseDiskstats([line('sda', 0, 0, 0), line('sdb', 0, 0, 0)].join('\n'));
    const after = parseDiskstats([line('sda', 2048, 1024, 250), line('sdb', 0, 0, 900)].join('\n'));
    expect(diskLoad(before, after, 1000)).toEqual({ busy: 90, readBytesPerSec: 2048 * 512, writeBytesPerSec: 1024 * 512 });
    // A counter that went back is left out; never more than 100 %.
    expect(diskLoad(after, before, 1000)).toEqual({ busy: 0, readBytesPerSec: 0, writeBytesPerSec: 0 });
    expect(diskLoad(before, parseDiskstats(line('sda', 0, 0, 5000)), 1000)?.busy).toBe(100);
    expect(diskLoad(before, after, 0)).toBeNull();
    expect(diskLoad(new Map(), after, 1000)).toBeNull();
  });

  it('samples between two looks, and has nothing where /proc/diskstats does not exist', () => {
    let text = line('sda', 0, 0, 0);
    let at = 0;
    const sample = diskSampler(() => text, () => at);
    text = line('sda', 4096, 0, 500);
    at = 2000;
    expect(sample()).toEqual({ busy: 25, readBytesPerSec: 4096 * 256, writeBytesPerSec: 0 });
    expect(diskSampler(() => null)()).toBeNull();
  });
});
