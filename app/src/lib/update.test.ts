import { describe, expect, it } from 'vitest';
import type { Translate } from './i18n';
import { installerUrl, showsUpdate, updateCommand, updateMessage, type UpdateInfo } from './update';

const info: UpdateInfo = { current: '0.20.24', install: 'docker', latest: '0.20.25', available: true, url: 'https://vidalune.com/install' };
const t = ((key: string, p?: Record<string, string | number>) => `${key}${p ? JSON.stringify(p) : ''}`) as Translate;

describe('update notice', () => {
  it('shows a newer version until Later is pressed for it', () => {
    expect(showsUpdate(info, null)).toBe(true);
    expect(showsUpdate(info, '0.20.25')).toBe(false);
    expect(showsUpdate(info, '0.20.24')).toBe(true);
    expect(showsUpdate({ ...info, available: false }, null)).toBe(false);
    expect(showsUpdate(undefined, null)).toBe(false);
  });

  it('says how to update this kind of install', () => {
    expect(updateCommand('docker')).toBe('docker compose pull && docker compose up -d');
    expect(updateCommand('deb')).toBe('sudo apt update && sudo apt upgrade');
    expect(updateCommand('windows')).toBe(null);
    expect(updateMessage(info, t)).toContain('update.docker{"command":"docker compose pull && docker compose up -d"}');
    expect(updateMessage({ ...info, install: 'windows' }, t)).toContain('update.windows');
    expect(installerUrl({ ...info, install: 'windows' })).toBe('https://vidalune.com/download/windows');
    expect(installerUrl(info)).toBe(null);
  });
});
