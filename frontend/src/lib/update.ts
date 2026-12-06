import type { UpdateInfo } from './types';

const KEY = 'vidalune.updateLater';

/** The command that updates this server, by how it was installed (none for Windows: run the installer). */
export function updateCommand(install: UpdateInfo['install']): string | null {
  if (install === 'docker') return 'docker compose pull && docker compose up -d';
  if (install === 'deb') return 'sudo apt update && sudo apt upgrade';
  return null;
}

/** The version "Later" was pressed for, in this browser. */
export function laterVersion(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberLater(version: string): void {
  try {
    localStorage.setItem(KEY, version);
  } catch {
    // Private window: the notice just comes back next time.
  }
}

/** Whether the notice shows: a newer version, and not put off for exactly that version. */
export function showsUpdate(info: UpdateInfo | undefined, later: string | null): boolean {
  return Boolean(info?.available && info.latest && info.latest !== later);
}
